import { mkdir, mkdtemp, rm, statfs } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User, Lecture, Attendance } from '../../src/models/index.js';
import { migrateIndexes } from '../migrate-indexes.js';
import { runRoot } from './config.js';

const ownership = new WeakSet();
const assertOwned = owned => { if (!ownership.has(owned)) throw new Error('Only this harness may own fixture databases'); };

export async function createOwnedDatabase() {
  // mongodb-memory-server resolves MONGOMS_* before explicit options. Ignore all
  // inherited overrides so systemBinary/ports/paths cannot redirect this run.
  for (const key of Object.keys(process.env)) if (key.startsWith('MONGOMS_')) delete process.env[key];
  // Supported by installed resolveConfig.js: fail closed without the cached binary,
  // avoiding download progress on the machine-readable report stream.
  process.env.MONGOMS_RUNTIME_DOWNLOAD = 'false';
  const { MongoMemoryReplSet } = await import('mongodb-memory-server-core');
  await mkdir(runRoot, { recursive: true, mode: 0o700 });
  if ((await statfs(runRoot)).type === 0x01021994) throw new Error('Harness requires disk-backed storage');
  const directory = await mkdtemp(runRoot + '/run-');
  const databaseName = 'sih_perf_' + randomBytes(12).toString('hex');
  let replica, client;
  const close = async () => {
    try { if (client) await client.close(); }
    finally { try { if (replica) await replica.stop(); } finally { await rm(directory, { recursive: true, force: true }); } }
  };
  try {
    const dbPath = directory + '/mongo';
    await mkdir(dbPath);
    replica = new MongoMemoryReplSet({
      binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      instanceOpts: [{ dbPath, args: ['--wiredTigerCacheSizeGB', '0.25'] }],
      replSet: { count: 1, storageEngine: 'wiredTiger', dbName: databaseName },
    });
    await replica.start();
    const uri = replica.getUri(databaseName);
    client = new mongoose.mongo.MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 5000 });
    await client.connect();
    const db = client.db(databaseName);
    const migration = await migrateIndexes(db, { apply: true });
    if (!migration.applied) throw new Error('Owned empty database migration blocked');
    const owned = { db, uri, directory, close, indexes: {} };
    ownership.add(owned);
    for (const name of ['users', 'lectures', 'attendances', 'qrsessions', 'authsessions', 'requestcounters']) {
      owned.indexes[name] = (await db.collection(name).indexes()).map(i => ({ name: i.name, unique: Boolean(i.unique) }));
    }
    return owned;
  } catch (error) { await close(); throw error; }
}

export async function seedFixtures(owned, { classes, students }) {
  assertOwned(owned);
  if (!Number.isInteger(classes) || classes < 1 || classes > 20 || !Number.isInteger(students) || students < 1 || students > 50) {
    throw new Error('Fixture bounds exceeded');
  }
  for (const name of ['users', 'lectures', 'attendances', 'qrsessions', 'authsessions']) {
    if (await owned.db.collection(name).countDocuments()) throw new Error('Seed requires empty owned database');
  }
  const password = randomBytes(24).toString('base64url'), hash = await bcrypt.hash(password, 12);
  const groups = [], now = new Date(), histories = [], historicalAttendance = [];
  const insert = async (model, docs) => {
    for (let offset = 0; offset < docs.length; offset += 200) {
      await owned.db.collection(model.collection.name).insertMany(docs.slice(offset, offset + 200));
    }
  };
  const document = (model, fields) => new model({ ...fields, createdAt: now, updatedAt: now }).toObject();
  for (let c = 0; c < classes; c++) {
    const cohort = { department: 'Synthetic', class: 'PERF' + c, section: 'A' };
    const makeUser = (role, n) => document(User, { ...cohort, role, password: hash, name: `Synthetic ${role} ${c} ${n}`,
      email: `${role}${c}n${n}@example.com`, employeeId: `${role}${c}n${n}` });
    const teacher = makeUser('teacher', 0), members = Array.from({ length: students }, (_, n) => makeUser('student', n));
    await insert(User, [teacher, ...members]);
    const lectureFields = { ...cohort, teacherId: teacher._id, teacherName: teacher.name,
      lectureNumber: '1', lectureName: 'Synthetic lesson', subject: 'Synthetic', date: now, startTime: '09:00', endTime: '10:00' };
    const lecture = document(Lecture, lectureFields);
    const roster = members.map(s => ({ studentId: s._id, name: s.name, employeeId: s.employeeId, email: s.email }));
    for (let day = 1; day <= 2; day++) {
      const historical = document(Lecture, { ...lectureFields, date: new Date(now - day * 86400000),
        status: 'completed', roster, rosterFrozenAt: new Date(now - day * 86400000), totalStudents: students });
      histories.push(historical);
      for (const [n, student] of members.entries()) if ((n + day + 1) % 4 !== 0) historicalAttendance.push(document(Attendance, {
        studentId: student._id, studentName: student.name, studentEmployeeId: student.employeeId,
        lectureId: historical._id, lectureName: historical.lectureName, ...cohort,
        teacherId: teacher._id, teacherName: teacher.name, status: 'present', markedAt: historical.date,
        source: 'TEACHER_OVERRIDE', markedBy: 'SYNTHETIC_HISTORY' }));
    }
    await insert(Lecture, [lecture]);
    groups.push({ teacher, students: members, lecture });
  }
  await insert(Lecture, histories);
  await insert(Attendance, historicalAttendance);
  const counts = {};
  for (const name of ['users', 'lectures', 'attendances']) counts[name] = await owned.db.collection(name).countDocuments();
  // Verify references independently in Mongo before creating sessions/timed load.
  const orphans = await owned.db.collection('attendances').aggregate([
    { $lookup: { from: 'users', localField: 'studentId', foreignField: '_id', as: 'student' } },
    { $lookup: { from: 'lectures', localField: 'lectureId', foreignField: '_id', as: 'lecture' } },
    { $lookup: { from: 'users', localField: 'teacherId', foreignField: '_id', as: 'teacher' } },
    { $match: { $or: [{ student: { $size: 0 } }, { lecture: { $size: 0 } }, { teacher: { $size: 0 } }] } }, { $count: 'count' },
  ]).toArray();
  if (orphans.length || counts.users !== classes * (students + 1) || counts.lectures !== classes * 3 ||
      counts.attendances !== historicalAttendance.length) throw new Error('Fixture count/reference verification failed');
  return { groups, password, counts, historyDays: 2 };
}

export async function reconcile(owned, attempts) {
  assertOwned(owned);
  const lectureIds = [...new Map(attempts.map(a => [a.lecture._id.toString(), a.lecture._id])).values()];
  const rows = await owned.db.collection('attendances').find({ lectureId: { $in: lectureIds } },
    { projection: { _id: 1, studentId: 1, lectureId: 1 } }).toArray();
  const key = (student, lecture) => student.toString() + '/' + lecture.toString();
  const byKey = new Map(), attempted = new Map();
  for (const row of rows) { const k = key(row.studentId, row.lectureId); byKey.set(k, [...(byKey.get(k) || []), row]); }
  let acceptedMissing = 0, responseIdentityMismatches = 0, acceptedResponses = 0, failedOrUncertainCommitted = 0;
  for (const attempt of attempts) {
    const k = key(attempt.student._id, attempt.lecture._id), records = byKey.get(k) || [];
    if (attempt.dispatched || attempt.status !== undefined || attempt.timeout) attempted.set(k, attempt);
    if (attempt.status === 200) {
      acceptedResponses++;
      if (!records.length) acceptedMissing++;
      if (records.length !== 1 || records[0]._id.toString() !== attempt.responseId) responseIdentityMismatches++;
    } else if (records.length && attempted.has(k)) failedOrUncertainCommitted++;
  }
  return { expectedDistinct: new Set(attempts.map(a => key(a.student._id, a.lecture._id))).size, durableRows: rows.length, acceptedResponses, acceptedMissing,
    responseIdentityMismatches, duplicateGroups: [...byKey.values()].filter(r => r.length > 1).length,
    failedOrUncertainCommitted, unattemptedCommitted: [...byKey.keys()].filter(k => !attempted.has(k)).length };
}
