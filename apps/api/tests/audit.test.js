import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { auditDatabase } from '../scripts/audit-data.js';
import { migrateIndexes } from '../scripts/migrate-indexes.js';

describe('read-only database audit', { concurrency: false }, () => {
  let replica;
  let client;
  let db;
  const now = new Date('2026-11-28T10:00:00Z');
  const id = () => new mongoose.Types.ObjectId();
  const identity = () => ({ teacherId: id(), lectureNumber: '1', class: 'BSc', section: 'A',
    date: new Date('2026-11-28T08:15:00Z'), identityDay: '2026-11-28' });

  before(async () => {
    replica = await MongoMemoryReplSet.create({
      binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    client = new mongoose.mongo.MongoClient(replica.getUri(), { monitorCommands: true });
    await client.connect();
    db = client.db('audit_fixture');
  });
  after(async () => {
    if (client) await client.close();
    if (replica) await replica.stop();
  });
  beforeEach(async () => {
    await db.dropDatabase();
    for (const name of ['users', 'lectures', 'attendances', 'qrsessions']) {
      await db.createCollection(name);
    }
  });

  test('clean data verifies the actual unique index and replica-set capability', async () => {
    const studentId = id();
    const lectureId = id();
    await db.collection('attendances').createIndex({ studentId: 1, lectureId: 1 }, { unique: true });
    await db.collection('users').insertOne({ _id: studentId, name: 'Private name', email: 'private@example.com' });
    await db.collection('lectures').insertOne({ ...identity(), _id: lectureId, presentStudents: 1 });
    await db.collection('attendances').insertOne({ studentId, lectureId, status: 'present' });
    await db.collection('qrsessions').insertOne({ lectureId, isActive: true,
      endTime: new Date('2026-11-28T10:01:00Z'), currentToken: 'private-token' });
    const result = await auditDatabase(db, { now });
    assert.equal(result.hasFindings, false);
    assert.equal(result.topology.supportsTransactions, true);
    assert.equal(result.indexes.attendanceStudentLectureUnique, true);
    assert.deepEqual(result.findings, {
      duplicateAttendanceGroups: 0, duplicateAttendanceExtraRows: 0,
      duplicateLiveQrLectureGroups: 0, expiredActiveQrSessions: 0,
      orphanAttendanceLectures: 0, orphanAttendanceStudents: 0, orphanQrLectures: 0,
      lecturePresentCounterMismatches: 0, duplicateLectureIdentityGroups: 0, duplicateLectureIdentityExtraRows: 0,
      invalidLectureIdentities: 0, missingLectureIdentityDays: 0, invalidLectureIdentityDays: 0, lectureIdentityIndexConflicts: 0,
    });
    const serialized = JSON.stringify(result);
    for (const secret of ['Private name', 'private@example.com', 'private-token', studentId.toString(), lectureId.toString()]) {
      assert.equal(serialized.includes(secret), false);
    }
  });

  test('counts duplicates, live conflicts, expiry, orphans and counter drift independently', async () => {
    const studentId = id();
    const missingStudentId = id();
    const lectureId = id();
    const missingLectureId = id();
    await db.collection('users').insertOne({ _id: studentId });
    await db.collection('lectures').insertOne({ ...identity(), _id: lectureId, presentStudents: 5 });
    await db.collection('attendances').insertMany([
      { studentId, lectureId, status: 'present' },
      { studentId, lectureId, status: 'present' },
      { studentId: missingStudentId, lectureId, status: 'present' },
      { studentId, lectureId: missingLectureId, status: 'present' },
    ]);
    await db.collection('qrsessions').insertMany([
      { lectureId, isActive: true, endTime: new Date('2026-11-28T10:01:00Z') },
      { lectureId, isActive: true, endTime: new Date('2026-11-28T10:01:00Z') },
      { lectureId, isActive: true, endTime: new Date('2026-11-28T09:59:00Z') },
      { lectureId: missingLectureId, isActive: false, endTime: new Date('2026-11-28T09:59:00Z') },
    ]);
    const result = await auditDatabase(db, { now });
    assert.equal(result.hasFindings, true);
    assert.equal(result.indexes.attendanceStudentLectureUnique, false);
    assert.deepEqual(result.findings, {
      duplicateAttendanceGroups: 1, duplicateAttendanceExtraRows: 1,
      duplicateLiveQrLectureGroups: 1, expiredActiveQrSessions: 1,
      orphanAttendanceLectures: 1, orphanAttendanceStudents: 1, orphanQrLectures: 1,
      lecturePresentCounterMismatches: 1, duplicateLectureIdentityGroups: 0, duplicateLectureIdentityExtraRows: 0,
      invalidLectureIdentities: 0, missingLectureIdentityDays: 0, invalidLectureIdentityDays: 0, lectureIdentityIndexConflicts: 0,
    });
  });

  test('does not modify rows or create indexes while auditing', async () => {
    const lectureId = id();
    await db.collection('lectures').insertOne({ ...identity(), _id: lectureId, presentStudents: 0 });
    const beforeRows = await db.collection('lectures').find().toArray();
    const beforeIndexes = await db.collection('attendances').listIndexes().toArray();
    const writes = [];
    const onCommand = event => {
      if (['insert', 'update', 'delete', 'findAndModify', 'create', 'createIndexes', 'drop', 'dropIndexes'].includes(event.commandName)) writes.push(event.commandName);
      if (event.commandName === 'aggregate') {
        assert.equal(event.command.pipeline.some(stage => '$out' in stage || '$merge' in stage), false);
      }
    };
    client.on('commandStarted', onCommand);
    try { await auditDatabase(db, { now }); await migrateIndexes(db); }
    finally { client.off('commandStarted', onCommand); }
    assert.deepEqual(writes, []);
    assert.deepEqual(await db.collection('lectures').find().toArray(), beforeRows);
    assert.deepEqual(await db.collection('attendances').listIndexes().toArray(), beforeIndexes);
  });

  test('index migration defaults to dry-run and applies only to an audited clean dataset', async () => {
    const preview = await migrateIndexes(db);
    assert.equal(preview.applied, false);
    assert.equal(preview.blocked, false);
    assert.equal((await db.collection('qrsessions').listIndexes().toArray()).length, 1);
    assert.equal((await db.collection('lectures').listIndexes().toArray()).length, 1);
    const result = await migrateIndexes(db, { apply: true });
    assert.equal(result.applied, true);
    const indexes = await db.collection('qrsessions').listIndexes().toArray();
    const active = indexes.find(index => index.name === 'qr_one_active_lecture');
    assert.equal(active.unique, true);
    assert.deepEqual(active.partialFilterExpression, { isActive: true });
    assert.equal((await auditDatabase(db)).indexes.attendanceStudentLectureUnique, true);
    assert.equal((await migrateIndexes(db, { apply: true })).applied, true);
    const cohortIndexes = (await db.collection('lectures').listIndexes().toArray())
      .filter(index => index.name === 'class_1_section_1_date_1');
    assert.equal(cohortIndexes.length, 1);
    assert.deepEqual(cohortIndexes[0].key, { class: 1, section: 1, date: 1 });
    assert.equal((await db.collection('users').listIndexes().toArray()).filter(index => index.unique).length, 2);
    const counterTtl = (await db.collection('requestcounters').listIndexes().toArray()).find(index => index.name === 'request_counter_ttl');
    assert.equal(counterTtl.expireAfterSeconds, 0);
    assert.deepEqual(counterTtl.key, { expiresAt: 1 });
  });

  test('migration reuses the existing schema default cohort index name', async () => {
    await db.collection('lectures').createIndex({ class: 1, section: 1, date: 1 });
    assert.equal((await migrateIndexes(db, { apply: true })).applied, true);
    const matches = (await db.collection('lectures').indexes())
      .filter(index => JSON.stringify(index.key) === JSON.stringify({ class: 1, section: 1, date: 1 }));
    assert.equal(matches.length, 1);
    assert.equal(matches[0].name, 'class_1_section_1_date_1');
  });

  test('migration rejects expired active conflicts before creating any unique indexes', async () => {
    const lectureId = id();
    await db.collection('lectures').insertOne({ _id: lectureId });
    await db.collection('qrsessions').insertMany([
      { sessionId: 'one', lectureId, isActive: true, endTime: new Date(0) },
      { sessionId: 'two', lectureId, isActive: true, endTime: new Date(0) },
    ]);
    const result = await migrateIndexes(db, { apply: true });
    assert.equal(result.blocked, true);
    assert.equal(result.applied, false);
    assert.equal(result.duplicateActiveQrLectureGroups, 1);
    assert.equal((await db.collection('qrsessions').listIndexes().toArray()).length, 1);
  });

  test('migration blocks duplicate user identities before any index creation', async () => {
    await db.collection('users').insertMany([{ email: 'same@example.com', employeeId: 'same' }, { email: 'same@example.com', employeeId: 'same' }]);
    const result = await migrateIndexes(db, { apply: true });
    assert.equal(result.blocked, true);
    assert.deepEqual(result.duplicateUsers, { email: 1, employeeId: 1 });
    assert.equal((await db.collection('qrsessions').listIndexes().toArray()).length, 1);
  });
  test('legacy same-India-day duplicates include deleted rows and block every migration mutation', async () => {
    const row = identity(); delete row.identityDay;
    await db.collection('lectures').insertMany([{ ...row, date: new Date('2026-11-27T18:30:00Z') },
      { ...row, date: new Date('2026-11-28T18:29:59.999Z'), deletedAt: now }]);
    const beforeRows = await db.collection('lectures').find().toArray();
    const result = await migrateIndexes(db, { apply: true });
    assert.equal(result.applied, false);
    assert.equal(result.blocked, true);
    assert.equal(result.audit.findings.duplicateLectureIdentityGroups, 1);
    assert.equal(result.audit.findings.duplicateLectureIdentityExtraRows, 1);
    assert.equal(result.audit.findings.missingLectureIdentityDays, 2);
    assert.deepEqual(await db.collection('lectures').find().toArray(), beforeRows);
    assert.equal((await db.collection('users').indexes()).length, 1);
    assert.equal((await db.collection('lectures').indexes()).length, 1);
    assert.equal(JSON.stringify(result).includes(row.teacherId.toString()), false);
  });

  test('dry-run leaves legacy days missing; apply backfills bounded batches then creates an idempotent full unique index', async () => {
    const rows = [identity(), identity(), identity()];
    rows[0].date = new Date('2026-11-27T18:30:00Z');
    rows[1].date = new Date('2026-11-28T18:30:00Z');
    rows[2].date = new Date('0000-01-01T00:00:00Z');
    rows.forEach(row => { delete row.identityDay; });
    await db.collection('lectures').insertMany(rows);
    const preview = await migrateIndexes(db);
    assert.equal(preview.blocked, false);
    assert.equal(preview.audit.findings.missingLectureIdentityDays, 3);
    assert.equal(await db.collection('lectures').countDocuments({ identityDay: { $exists: true } }), 0);
    assert.equal((await migrateIndexes(db, { apply: true, batchSize: 1 })).applied, true);
    const stored = await db.collection('lectures').find().sort({ _id: 1 }).toArray();
    const byId = new Map(stored.map(row => [row._id.toString(), row.identityDay]));
    assert.deepEqual(rows.map(row => byId.get(row._id.toString())), ['2026-11-28', '2026-11-29', '0000-01-01']);
    const audit = await auditDatabase(db);
    assert.equal(audit.hasFindings, false);
    assert.equal(audit.indexes.lectureIdentityUnique, true);
    assert.equal((await migrateIndexes(db, { apply: true })).applied, true);
    assert.equal((await db.collection('lectures').indexes()).filter(row => row.name === 'lecture_identity_unique').length, 1);
    await assert.rejects(db.collection('lectures').insertOne({ ...rows[0], _id: id(), identityDay: '2026-11-28' }), error => error.code === 11000);
  });

  test('invalid identity values and malformed or stale canonical days block all writes', async () => {
    const cases = [{ teacherId: 'invalid' }, { lectureNumber: '' }, { class: null }, { section: ' A ' },
      { date: '2026-11-28' }, { date: new Date('9999-12-31T20:00:00Z') },
      { identityDay: '2026-2-03' }, { identityDay: '2026-11-29' }, { identityDay: null }];
    await db.collection('lectures').insertMany(cases.map(change => ({ ...identity(), ...change })));
    const rows = await db.collection('lectures').find().toArray();
    const result = await migrateIndexes(db, { apply: true });
    assert.equal(result.applied, false);
    assert.equal(result.blocked, true);
    assert.equal(result.audit.findings.invalidLectureIdentities, 6);
    assert.equal(result.audit.findings.invalidLectureIdentityDays, 3);
    assert.deepEqual(await db.collection('lectures').find().toArray(), rows);
    assert.equal((await db.collection('users').indexes()).length, 1);
  });

  test('an incompatible existing identity index blocks migration before backfill or other indexes', async () => {
    const row = identity(); delete row.identityDay;
    await db.collection('lectures').insertOne(row);
    await db.collection('lectures').createIndex({ teacherId: 1, lectureNumber: 1, class: 1, section: 1, identityDay: 1 },
      { name: 'lecture_identity_unique' });
    const result = await migrateIndexes(db, { apply: true });
    assert.equal(result.blocked, true);
    assert.equal(result.audit.indexes.lectureIdentityUnique, false);
    assert.equal(result.audit.findings.lectureIdentityIndexConflicts, 1);
    assert.equal(await db.collection('lectures').countDocuments({ identityDay: { $exists: true } }), 0);
    assert.equal((await db.collection('users').indexes()).length, 1);
  });

  test('same-name identity index with reordered compound fields blocks before backfill', async () => {
    const row = identity(); delete row.identityDay;
    await db.collection('lectures').insertOne(row);
    await db.collection('lectures').createIndex({ lectureNumber: 1, teacherId: 1, class: 1, section: 1, identityDay: 1 },
      { name: 'lecture_identity_unique', unique: true });
    const result = await migrateIndexes(db, { apply: true });
    assert.equal(result.blocked, true);
    assert.equal(result.applied, false);
    assert.equal(result.audit.findings.lectureIdentityIndexConflicts, 1);
    assert.equal(await db.collection('lectures').countDocuments({ identityDay: { $exists: true } }), 0);
    assert.equal((await db.collection('users').indexes()).length, 1);
  });

  test('a differently named descending case insensitive identity index blocks before backfill', async () => {
    const row = identity(); delete row.identityDay;
    await db.collection('lectures').insertOne(row);
    await db.collection('lectures').createIndex({ teacherId: 1, lectureNumber: -1, class: 1, section: 1, identityDay: 1 },
      { name: 'old_identity_ci', unique: true, collation: { locale: 'en', strength: 2 } });
    const result = await migrateIndexes(db, { apply: true });
    assert.equal(result.blocked, true);
    assert.equal(result.applied, false);
    assert.equal(result.audit.findings.lectureIdentityIndexConflicts, 1);
    assert.equal(await db.collection('lectures').countDocuments({ identityDay: { $exists: true } }), 0);
    assert.equal((await db.collection('users').indexes()).length, 1);
  });

});
