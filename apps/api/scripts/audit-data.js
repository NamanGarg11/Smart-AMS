import mongoose from 'mongoose';
import { identityDayExpression, LECTURE_IDENTITY_INDEX, hasIdentityFields, compatibleIdentityIndex } from '../src/utils/lectureIdentity.js';
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// All identity grouping stays in MongoDB; output contains counts and booleans only.
async function auditLectureIdentities(db) {
  const textFields = ['lectureNumber', 'class', 'section'];
  const validText = field => ({ $cond: [{ $eq: [{ $type: '$' + field }, 'string'] },
    { $and: [{ $ne: [{ $trim: { input: '$' + field } }, ''] },
      { $eq: ['$' + field, { $trim: { input: '$' + field } }] }] }, false] });
  const [row] = await db.collection('lectures').aggregate([
    { $set: { derivedDay: identityDayExpression } },
    { $set: { validIdentity: { $and: [{ $eq: [{ $type: '$teacherId' }, 'objectId'] },
      { $ne: ['$derivedDay', null] }, ...textFields.map(validText)] } } },
    { $facet: {
      invalid: [{ $match: { validIdentity: false } }, { $count: 'count' }],
      missing: [{ $match: { identityDay: { $exists: false } } }, { $count: 'count' }],
      invalidDay: [{ $match: { identityDay: { $exists: true }, derivedDay: { $ne: null },
        $expr: { $ne: ['$identityDay', '$derivedDay'] } } }, { $count: 'count' }],
      duplicates: [{ $match: { validIdentity: true } },
        { $group: { _id: { teacherId: '$teacherId', lectureNumber: '$lectureNumber', class: '$class', section: '$section', day: '$derivedDay' }, rows: { $sum: 1 } } },
        { $match: { rows: { $gt: 1 } } },
        { $group: { _id: null, groups: { $sum: 1 }, extraRows: { $sum: { $subtract: ['$rows', 1] } } } }],
    } },
  ], { collation: { locale: 'simple' } }).toArray();
  let indexes;
  try { indexes = await db.collection('lectures').listIndexes().toArray(); }
  catch (error) { if (error.code !== 26) throw error; indexes = []; }
  return {
    unique: indexes.some(compatibleIdentityIndex),
    findings: {
      duplicateLectureIdentityGroups: row.duplicates[0]?.groups || 0,
      duplicateLectureIdentityExtraRows: row.duplicates[0]?.extraRows || 0,
      invalidLectureIdentities: row.invalid[0]?.count || 0,
      missingLectureIdentityDays: row.missing[0]?.count || 0,
      invalidLectureIdentityDays: row.invalidDay[0]?.count || 0,
      lectureIdentityIndexConflicts: indexes.filter(index =>
        (index.name === LECTURE_IDENTITY_INDEX || hasIdentityFields(index.key)) && !compatibleIdentityIndex(index)).length,
    },
  };
}

// Native driver only: importing Mongoose models here could create indexes on live data.
export async function auditDatabase(db, { now = new Date() } = {}) {
  const count = async (collection, pipeline) => {
    const [row] = await db.collection(collection).aggregate([...pipeline, { $count: 'count' }]).toArray();
    return row?.count || 0;
  };
  const orphans = (collection, field, parent) => count(collection, [
    { $lookup: { from: parent, localField: field, foreignField: '_id', as: 'parent' } },
    { $match: { parent: { $size: 0 } } },
  ]);
  const duplicateAttendance = await db.collection('attendances').aggregate([
    { $group: { _id: { studentId: '$studentId', lectureId: '$lectureId' }, rows: { $sum: 1 } } },
    { $match: { rows: { $gt: 1 } } },
    { $group: { _id: null, groups: { $sum: 1 }, extraRows: { $sum: { $subtract: ['$rows', 1] } } } },
  ]).toArray();
  const hello = await db.command({ hello: 1 });
  let attendanceIndexes;
  try { attendanceIndexes = await db.collection('attendances').listIndexes().toArray(); }
  catch (error) {
    if (error.code !== 26) throw error;
    attendanceIndexes = [];
  }
  const topology = {
    type: hello.setName ? 'replicaSet' : hello.msg === 'isdbgrid' ? 'mongos' : 'standalone',
    supportsTransactions: Boolean(hello.logicalSessionTimeoutMinutes != null &&
      ((hello.setName && hello.maxWireVersion >= 7) || (hello.msg === 'isdbgrid' && hello.maxWireVersion >= 8))),
  };
  const lectureIdentities = await auditLectureIdentities(db);
  const indexes = {
    lectureIdentityUnique: lectureIdentities.unique,
    attendanceStudentLectureUnique: attendanceIndexes.some(index => index.unique === true &&
      index.key.studentId === 1 && index.key.lectureId === 1 && Object.keys(index.key).length === 2 &&
      !index.sparse && !index.partialFilterExpression),
  };
  const findings = {
    ...lectureIdentities.findings,
    duplicateAttendanceGroups: duplicateAttendance[0]?.groups || 0,
    duplicateAttendanceExtraRows: duplicateAttendance[0]?.extraRows || 0,
    duplicateLiveQrLectureGroups: await count('qrsessions', [
      { $match: { isActive: true, endTime: { $gt: now } } },
      { $group: { _id: '$lectureId', rows: { $sum: 1 } } },
      { $match: { rows: { $gt: 1 } } },
    ]),
    expiredActiveQrSessions: await db.collection('qrsessions').countDocuments({ isActive: true, endTime: { $lte: now } }),
    orphanAttendanceLectures: await orphans('attendances', 'lectureId', 'lectures'),
    orphanAttendanceStudents: await orphans('attendances', 'studentId', 'users'),
    orphanQrLectures: await orphans('qrsessions', 'lectureId', 'lectures'),
    lecturePresentCounterMismatches: await count('lectures', [
      { $lookup: { from: 'attendances', let: { lecture: '$_id' }, pipeline: [
        { $match: { $expr: { $and: [{ $eq: ['$lectureId', '$$lecture'] }, { $eq: ['$status', 'present'] }] } } },
        { $count: 'count' },
      ], as: 'attendanceCount' } },
      { $match: { $expr: { $ne: [
        { $ifNull: ['$presentStudents', 0] },
        { $ifNull: [{ $arrayElemAt: ['$attendanceCount.count', 0] }, 0] },
      ] } } },
    ]),
  };
  return { hasFindings: Object.values(findings).some(value => value > 0), topology, indexes, findings };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  dotenv.config({ quiet: true });
  let client;
  try {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
    client = new mongoose.mongo.MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    const result = await auditDatabase(client.db());
    console.log(JSON.stringify(result, null, 2));
    if (result.hasFindings || !result.topology.supportsTransactions || !result.indexes.attendanceStudentLectureUnique || !result.indexes.lectureIdentityUnique) process.exitCode = 2;
  } catch (error) {
    // Never print connection URIs, credentials, documents or driver error messages.
    console.error(JSON.stringify({ error: 'Database audit failed', code: String(error.code || error.name) }));
    process.exitCode = 1;
  } finally {
    if (client) await client.close();
  }
}
