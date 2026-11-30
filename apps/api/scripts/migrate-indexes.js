import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { identityDayExpression, LECTURE_IDENTITY_INDEX, LECTURE_IDENTITY_KEY } from '../src/utils/lectureIdentity.js';
import { auditDatabase } from './audit-data.js';

export async function migrateIndexes(db, { apply = false, batchSize = 200 } = {}) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000) throw new Error('Invalid migration batch size');
  const audit = await auditDatabase(db);
  const [duplicate] = await db.collection('qrsessions').aggregate([
    { $match: { isActive: true } }, { $group: { _id: '$lectureId', count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } }, { $count: 'count' },
  ]).toArray();
  const [sessionDuplicate] = await db.collection('qrsessions').aggregate([
    { $group: { _id: '$sessionId', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }, { $count: 'count' },
  ]).toArray();
  const duplicateUsers = {};
  for (const field of ['email', 'employeeId']) {
    const [row] = await db.collection('users').aggregate([
      { $group: { _id: `$${field}`, count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }, { $count: 'count' },
    ]).toArray();
    duplicateUsers[field] = row?.count || 0;
  }
  const blocked = !audit.topology.supportsTransactions || Boolean(duplicate?.count || sessionDuplicate?.count || Object.values(duplicateUsers).some(Boolean) ||
    Object.entries(audit.findings).some(([key, value]) => !['lecturePresentCounterMismatches', 'missingLectureIdentityDays'].includes(key) && value > 0));
  const result = { applied: false, blocked, duplicateActiveQrLectureGroups: duplicate?.count || 0,
    duplicateSessionIdGroups: sessionDuplicate?.count || 0, duplicateUsers, audit };
  if (!apply || blocked) return result;
  // Pause ALL writers for the complete audit/backfill/index window. Missing days alone are repairable.
  // Only missing values are filled; malformed/stale values require reviewed source-data correction.
  // Bounded _id batches are resumable: reruns skip previously filled rows. No rows are merged/deleted.
  for (;;) {
    const rows = await db.collection('lectures').find({ identityDay: { $exists: false } }, { projection: { _id: 1 } })
      .sort({ _id: 1 }).limit(batchSize).toArray();
    if (!rows.length) break;
    await db.collection('lectures').updateMany({ _id: { $in: rows.map(row => row._id) }, identityDay: { $exists: false } },
      [{ $set: { identityDay: identityDayExpression } }]);
  }
  await db.collection('lectures').createIndex(LECTURE_IDENTITY_KEY,
    { name: LECTURE_IDENTITY_INDEX, unique: true, collation: { locale: 'simple' } });
  await db.collection('users').createIndex({ email: 1 }, { unique: true });
  await db.collection('users').createIndex({ employeeId: 1 }, { unique: true });
  // Requires a write-paused migration window: audit and index creation are not one snapshot.
  await db.collection('attendances').createIndex({ studentId: 1, lectureId: 1 }, { unique: true });
  await db.collection('qrsessions').createIndex({ sessionId: 1 }, { unique: true });
  await db.collection('qrsessions').createIndex({ lectureId: 1 }, {
    name: 'qr_one_active_lecture', unique: true, partialFilterExpression: { isActive: true },
  });
  await db.collection('qrsessions').createIndex({ endTime: 1 }, { expireAfterSeconds: 7200 });
  // Existing schema default name: supports the student's unfrozen cohort OR branch.
  await db.collection('lectures').createIndex({ class: 1, section: 1, date: 1 });
  await db.collection('lectures').createIndex({ 'roster.studentId': 1, status: 1, date: -1, _id: -1 }, { name: 'roster_student_completed_date' });
  await db.collection('lectures').createIndex({ teacherId: 1, status: 1, date: -1, _id: -1 }, { name: 'teacher_completed_date' });
  await db.collection('attendances').createIndex({ lectureId: 1, status: 1 }, { name: 'lecture_status' });
  await db.collection('attendanceaudits').createIndex({ lectureId: 1, studentId: 1, createdAt: -1, _id: -1 }, { name: 'attendance_audit_history' });
  await db.collection('authsessions').createIndex({ publicId: 1 }, { unique: true });
  await db.collection('authsessions').createIndex({ userId: 1, revokedAt: 1, absoluteExpiresAt: 1 }, { name: 'own_active_sessions' });
  await db.collection('authsessions').createIndex({ absoluteExpiresAt: 1 }, { expireAfterSeconds: 0, name: 'session_absolute_ttl' });
  await db.collection('authattempts').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'auth_attempt_ttl' });
  await db.collection('requestcounters').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'request_counter_ttl' });
  return { ...result, applied: true };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  dotenv.config({ quiet: true });
  let client;
  try {
    if (!process.env.MONGODB_URI) throw new Error('Missing database URI');
    client = new mongoose.mongo.MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    const result = await migrateIndexes(client.db(), { apply: process.argv.includes('--apply') });
    console.log(JSON.stringify(result, null, 2));
    if (result.blocked) process.exitCode = 2;
  } catch (error) {
    console.error(JSON.stringify({ error: 'Index migration failed', code: String(error.code || error.name) }));
    process.exitCode = 1;
  } finally { if (client) await client.close(); }
}
