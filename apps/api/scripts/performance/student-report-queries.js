import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import mongoose from 'mongoose';
import { studentReport, reportOptions, lectureFilters } from '../../src/utils/reportQueries.js';
import { assertOwned } from './fixtures.js';
import { percentiles } from './load.js';
import { summarizePlan } from './student-queries.js';

const clone = value => mongoose.mongo.BSON.deserialize(mongoose.mongo.BSON.serialize({ value })).value;
const foreignFields = { _id: 1, subject: 1, date: 1, startTime: 1, endTime: 1, rosterFrozenAt: 1, class: 1, section: 1 };
const historyFields = { _id: 1, studentId: 1, studentName: 1, studentEmployeeId: 1, lectureId: 1, lectureName: 1,
  class: 1, section: 1, teacherId: 1, teacherName: 1, status: 1, markedAt: 1, markedBy: 1, lastCorrectedAt: 1,
  ...Object.fromEntries(Object.keys(foreignFields).map(key => ['lecture.' + key, 1])) };

// Frozen pre-optimization pipelines, expressed as data rather than evaluated
// historical source. They remain an independent native MongoDB oracle.
export function originalStudentReportPipelines(actor, target, query = {}) {
  const options = reportOptions(query), studentId = new mongoose.Types.ObjectId(target._id);
  const owner = actor.role === 'teacher' ? { teacherId: actor._id } : {};
  return { options, history: [
    { $match: { studentId, ...owner } },
    { $lookup: { from: 'lectures', localField: 'lectureId', foreignField: '_id', as: 'lecture' } },
    { $unwind: { path: '$lecture', preserveNullAndEmptyArrays: true } },
    { $set: { reportDate: { $ifNull: ['$lecture.date', '$markedAt'] } } },
    { $match: lectureFilters(options, 'reportDate', 'lecture.') },
    { $facet: {
      attendance: [{ $sort: { reportDate: -1, _id: -1 } }, { $skip: (options.page - 1) * options.limit }, { $limit: options.limit },
        { $project: { _id: 1, studentId: 1, studentName: 1, studentEmployeeId: 1, lectureName: 1, class: 1, section: 1,
          teacherId: 1, teacherName: 1, status: 1, markedAt: 1, markedBy: 1, lastCorrectedAt: 1,
          lectureId: { $cond: [{ $eq: [{ $type: '$lecture._id' }, 'missing'] }, '$lectureId', {
            _id: '$lecture._id', subject: '$lecture.subject', date: '$lecture.date', startTime: '$lecture.startTime', endTime: '$lecture.endTime' }] } } }],
      count: [{ $count: 'count' }],
      coverage: [{ $group: { _id: null,
        orphanRecords: { $sum: { $cond: [{ $eq: [{ $type: '$lecture._id' }, 'missing'] }, 1, 0] } },
        legacyRecords: { $sum: { $cond: [{ $and: [{ $ne: [{ $type: '$lecture._id' }, 'missing'] },
          { $ne: [{ $type: '$lecture.rosterFrozenAt' }, 'date'] }] }, 1, 0] } } } }],
    } },
  ], stats: [
    { $match: { status: 'completed', rosterFrozenAt: { $type: 'date' }, 'roster.studentId': studentId,
      ...owner, ...lectureFilters(options) } }, { $project: { _id: 1 } },
    { $lookup: { from: 'attendances', let: { lecture: '$_id' }, pipeline: [
      { $match: { $expr: { $eq: ['$lectureId', '$$lecture'] }, studentId } }, { $project: { studentId: 1, status: 1 } }], as: 'records' } },
    { $set: { record: { $arrayElemAt: ['$records', 0] } } },
    { $group: { _id: null, totalClasses: { $sum: 1 },
      presentClasses: { $sum: { $cond: [{ $eq: ['$record.status', 'present'] }, 1, 0] } },
      lateClasses: { $sum: { $cond: [{ $eq: ['$record.status', 'late'] }, 1, 0] } } } },
  ], legacy: target.class && target.section ? { status: 'completed', rosterFrozenAt: { $exists: false },
    class: target.class, section: target.section, ...owner, ...lectureFilters(options) } : null };
}

export async function originalStudentReport(db, actor, target, query = {}) {
  const p = originalStudentReportPipelines(actor, target, query);
  const [[row], [totals], legacyCohortLectures] = await Promise.all([
    db.collection('attendances').aggregate(p.history, { maxTimeMS: 3000 }).toArray(),
    db.collection('lectures').aggregate(p.stats, { maxTimeMS: 3000 }).toArray(),
    p.legacy ? db.collection('lectures').countDocuments(p.legacy, { maxTimeMS: 3000 }) : 0]);
  const totalClasses = totals?.totalClasses || 0, presentClasses = totals?.presentClasses || 0, lateClasses = totals?.lateClasses || 0;
  const attendedClasses = presentClasses + lateClasses;
  const coverage = { scope: 'known_frozen_rosters', timezone: 'Asia/Kolkata', legacyRecords: row?.coverage[0]?.legacyRecords || 0,
    orphanRecords: row?.coverage[0]?.orphanRecords || 0, legacyCohortLectures };
  return { attendance: row?.attendance || [], statistics: { totalClasses, presentClasses, lateClasses, attendedClasses,
    absentClasses: totalClasses - attendedClasses, attendancePercentage: totalClasses ? Math.round(attendedClasses / totalClasses * 100) : 0 },
  coverage: { ...coverage, hasUnknownHistory: Boolean(coverage.legacyRecords || coverage.orphanRecords || legacyCohortLectures) },
  pagination: { current: p.options.page, pages: Math.ceil((row?.count[0]?.count || 0) / p.options.limit), total: row?.count[0]?.count || 0 } };
}

// Diagnostic variants only: compare the exact original emitted pipeline and
// both projection placements before selecting a production change.
export function historyCandidatePipelines(original) {
  const baseline = clone(original), postJoin = clone(original), foreign = clone(original);
  const lookup = baseline.findIndex(stage => stage.$lookup?.from === 'lectures');
  if (lookup < 0 || !baseline[lookup + 1]?.$unwind) throw new Error('Unexpected student history pipeline');
  postJoin.splice(lookup + 2, 0, { $project: historyFields });
  foreign[lookup].$lookup.pipeline = [{ $project: foreignFields }];
  return { baseline, postJoin, foreign };
}

export async function captureStudentReport(owned, student) {
  assertOwned(owned);
  const pipelines = {};
  const listener = event => {
    if (event.commandName !== 'aggregate') return;
    if (event.command.aggregate === 'attendances') pipelines.history = clone(event.command.pipeline);
    if (event.command.aggregate === 'lectures' && event.command.pipeline.some(stage => stage.$lookup)) pipelines.stats = clone(event.command.pipeline);
    else if (event.command.aggregate === 'lectures') (pipelines.counts ??= []).push(clone(event.command.pipeline));
  };
  const client = mongoose.connection.getClient(); client.on('commandStarted', listener);
  try {
    const begin = performance.now(), result = await studentReport(student, student, {});
    return { pipelines, result, wallMs: performance.now() - begin };
  } finally { client.off('commandStarted', listener); }
}

const digest = value => createHash('sha256').update(mongoose.mongo.BSON.serialize({ value })).digest('hex');
export async function compareStudentReportPipelines(owned, pipelines) {
  assertOwned(owned);
  if (!pipelines.history || !pipelines.stats) throw new Error('Student report pipelines were not captured');
  const results = {};
  const baseline = await owned.db.collection('attendances').aggregate(pipelines.history, { maxTimeMS: 3000 }).toArray();
  for (const [name, pipeline] of Object.entries(historyCandidatePipelines(pipelines.history))) {
    const collection = owned.db.collection('attendances'), times = [];
    for (let n = 0; n < 8; n++) {
      const begin = performance.now(), rows = await collection.aggregate(pipeline, { maxTimeMS: 3000 }).toArray();
      times.push(performance.now() - begin); assert.deepEqual(rows, baseline);
    }
    const plan = await collection.aggregate(pipeline, { maxTimeMS: 3000 }).explain('executionStats');
    const facet = pipeline.findIndex(stage => stage.$facet);
    const [size] = await collection.aggregate([...pipeline.slice(0, facet), { $group: { _id: null,
      rows: { $sum: 1 }, bytes: { $sum: { $bsonSize: '$$ROOT' } } } }], { maxTimeMS: 3000 }).toArray();
    results[name] = { samples: times.length, wallMs: times, latencyMs: percentiles(times), dtoDigest: digest(baseline),
      rowsBeforeFacet: size?.rows || 0, bytesBeforeFacet: size?.bytes || 0, plan: summarizePlan(plan),
      lookups: (plan.stages || []).filter(stage => stage.$lookup).map(stage => ({
        docsExamined: stage.totalDocsExamined, keysExamined: stage.totalKeysExamined, collectionScans: stage.collectionScans,
        indexesUsed: stage.indexesUsed, returned: stage.nReturned, executionTimeMs: stage.executionTimeMillisEstimate })) };
  }
  const times = [];
  for (let n = 0; n < 8; n++) { const begin = performance.now();
    await owned.db.collection('lectures').aggregate(pipelines.stats, { maxTimeMS: 3000 }).toArray(); times.push(performance.now() - begin); }
  const plan = await owned.db.collection('lectures').aggregate(pipelines.stats, { maxTimeMS: 3000 }).explain('executionStats');
  return { history: results, stats: { samples: times.length, wallMs: times, latencyMs: percentiles(times), plan: summarizePlan(plan),
    lookups: (plan.stages || []).filter(stage => stage.$lookup).map(stage => ({ docsExamined: stage.totalDocsExamined,
      keysExamined: stage.totalKeysExamined, indexesUsed: stage.indexesUsed, returned: stage.nReturned })) } };
}

export async function measureActualStudentReport(owned, pipelines) {
  assertOwned(owned);
  const probes = [['historyAndAttendedStats', 'attendances', pipelines.history],
    ...(pipelines.counts || []).map(pipeline => [countProbeName(pipeline), 'lectures', pipeline])];
  const results = {};
  for (const [name, collection, pipeline] of probes) {
    const times = [];
    for (let n = 0; n < 8; n++) { const begin = performance.now();
      await owned.db.collection(collection).aggregate(pipeline, { maxTimeMS: 3000 }).toArray(); times.push(performance.now() - begin); }
    const plan = await owned.db.collection(collection).aggregate(pipeline, { maxTimeMS: 3000 }).explain('executionStats');
    results[name] = { samples: times.length, wallMs: times, latencyMs: percentiles(times), plan: summarizePlan(plan),
      lookups: (plan.stages || []).filter(stage => stage.$lookup).map(stage => ({ docsExamined: stage.totalDocsExamined,
        keysExamined: stage.totalKeysExamined, indexesUsed: stage.indexesUsed, returned: stage.nReturned })) };
  }
  return results;
}

export function countProbeName(pipeline) {
  const frozen = pipeline.find(stage => stage.$match)?.$match.rosterFrozenAt;
  if (frozen?.$type === 'date') return 'eligibleDenominator';
  if (frozen?.$exists === false) return 'legacyCount';
  throw new Error('Unexpected student count pipeline');
}
