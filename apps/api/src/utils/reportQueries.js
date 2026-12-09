import mongoose from 'mongoose';
import { Attendance, Lecture } from '../models/index.js';

const invalid = () => Object.assign(new Error('Invalid report filters'), { status: 400 });
const literal = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function reportOptions(query) {
  const integer = (value, fallback, max) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > max) throw invalid();
    return Number(value);
  };
  const text = key => {
    const value = query[key];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || value.length > 100) throw invalid();
    return value;
  };
  const day = key => {
    const value = text(key);
    if (value === undefined) return undefined;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid();
    const utc = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 10) !== value) throw invalid();
    return utc.getTime() - 19800000; // Asia/Kolkata is UTC+05:30, without daylight saving.
  };
  const start = day('startDate'), end = day('endDate');
  if (start !== undefined && end !== undefined && (start > end || end - start > 366 * 86400000)) throw invalid();
  return { page: integer(query.page, 1, 100000), limit: integer(query.limit, 10, 100),
    start, end: end === undefined ? undefined : end + 86400000,
    subject: text('subject'), class: text('class'), section: text('section') };
}

export function lectureFilters(options, dateField = 'date', prefix = '') {
  const filter = {};
  if (options.start !== undefined || options.end !== undefined) filter[dateField] = {
    ...(options.start === undefined ? {} : { $gte: new Date(options.start) }),
    ...(options.end === undefined ? {} : { $lt: new Date(options.end) }),
  };
  if (options.subject) filter[prefix + 'subject'] = { $regex: literal(options.subject), $options: 'i' };
  for (const key of ['class', 'section']) if (options[key]) filter[prefix + key] = options[key];
  return filter;
}
const pagination = (options, total) => ({ current: options.page, pages: Math.ceil(total / options.limit), total });
const owner = actor => actor.role === 'teacher' ? { teacherId: actor._id } : {};
const attendanceLookup = studentId => ({ $lookup: { from: 'attendances', let: { lecture: '$_id' }, pipeline: [
  { $match: { $expr: { $eq: ['$lectureId', '$$lecture'] }, ...(studentId ? { studentId } : {}) } },
  { $project: { studentId: 1, status: 1 } },
], as: 'records' } });

export async function studentReport(actor, target, query) {
  const options = reportOptions(query);
  const studentId = new mongoose.Types.ObjectId(target._id);
  // History is owned by Attendance.teacherId; statistics are owned by the
  // eligible Lecture.teacherId. Keep these independent even for stale rows.
  const historyFilter = { ...owner(actor), ...lectureFilters(options, 'reportDate', 'lecture.') };
  const eligible = { status: 'completed', rosterFrozenAt: { $type: 'date' }, 'roster.studentId': studentId,
    ...owner(actor), ...lectureFilters(options) };
  const history = Attendance.aggregate([
    { $match: { studentId } },
    { $lookup: { from: 'lectures', localField: 'lectureId', foreignField: '_id', as: 'lecture' } },
    { $unwind: { path: '$lecture', preserveNullAndEmptyArrays: true } },
    // Retain the equality lookup, but discard frozen identity payload before
    // pagination/coverage/statistics facets. Only a membership boolean is needed.
    { $project: { _id: 1, studentId: 1, studentName: 1, studentEmployeeId: 1, lectureId: 1, lectureName: 1,
      class: 1, section: 1, teacherId: 1, teacherName: 1, status: 1, markedAt: 1, markedBy: 1, lastCorrectedAt: 1,
      'lecture._id': 1, 'lecture.subject': 1, 'lecture.date': 1, 'lecture.startTime': 1, 'lecture.endTime': 1,
      'lecture.class': 1, 'lecture.section': 1, 'lecture.rosterFrozenAt': 1, 'lecture.status': 1, 'lecture.teacherId': 1,
      'lecture.eligible': { $in: [studentId, { $ifNull: ['$lecture.roster.studentId', []] }] } } },
    { $set: { reportDate: { $ifNull: ['$lecture.date', '$markedAt'] } } },
    { $facet: {
      attendance: [ { $match: historyFilter }, { $sort: { reportDate: -1, _id: -1 } },
        { $skip: (options.page - 1) * options.limit }, { $limit: options.limit },
        { $project: { _id: 1, studentId: 1, studentName: 1, studentEmployeeId: 1, lectureName: 1, class: 1, section: 1,
          teacherId: 1, teacherName: 1, status: 1, markedAt: 1, markedBy: 1, lastCorrectedAt: 1,
          lectureId: { $cond: [{ $eq: [{ $type: '$lecture._id' }, 'missing'] }, '$lectureId', {
            _id: '$lecture._id', subject: '$lecture.subject', date: '$lecture.date', startTime: '$lecture.startTime', endTime: '$lecture.endTime',
          }] } } } ],
      count: [{ $match: historyFilter }, { $count: 'count' }],
      coverage: [{ $match: historyFilter }, { $group: { _id: null,
        orphanRecords: { $sum: { $cond: [{ $eq: [{ $type: '$lecture._id' }, 'missing'] }, 1, 0] } },
        legacyRecords: { $sum: { $cond: [{ $and: [
          { $ne: [{ $type: '$lecture._id' }, 'missing'] }, { $ne: [{ $type: '$lecture.rosterFrozenAt' }, 'date'] },
        ] }, 1, 0] } },
      } }],
      statistics: [{ $match: { 'lecture.status': 'completed', 'lecture.rosterFrozenAt': { $type: 'date' },
        'lecture.eligible': true, ...(actor.role === 'teacher' ? { 'lecture.teacherId': actor._id } : {}),
        ...lectureFilters(options, 'lecture.date', 'lecture.') } },
      { $group: { _id: '$lecture._id', status: { $first: '$status' } } },
      { $group: { _id: null,
        presentClasses: { $sum: { $cond: [{ $eq: ['$status', 'present'] }, 1, 0] } },
        lateClasses: { $sum: { $cond: [{ $eq: ['$status', 'late'] }, 1, 0] } },
      } }],
    } },
  ]);
  // Missing attendance still contributes to the denominator. This indexed
  // count replaces a correlated attendance lookup for every eligible lecture.
  const total = Lecture.countDocuments(eligible);
  const legacyCount = target.class && target.section ? Lecture.countDocuments({ status: 'completed',
    rosterFrozenAt: { $exists: false }, class: target.class, section: target.section, ...owner(actor), ...lectureFilters(options) }) : null;
  // MongoDB 5+ snapshot reads pin all three commands to one committed view.
  // Stop/corrections may run between commands; independent reads can otherwise
  // combine an old denominator with new attendance and report negative absence.
  const session = await mongoose.startSession({ snapshot: true });
  let result, totalClasses, legacyCohortLectures;
  try {
    // Explicit concern also overrides readConcernLevel in a deployment URI.
    totalClasses = await total.session(session).readConcern('snapshot');
    [result] = await history.session(session).readConcern('snapshot');
    legacyCohortLectures = legacyCount ? await legacyCount.session(session).readConcern('snapshot') : 0;
  } finally { await session.endSession(); }
  const totals = result?.statistics[0];
  const statistics = { totalClasses, presentClasses: totals?.presentClasses || 0, lateClasses: totals?.lateClasses || 0 };
  statistics.attendedClasses = statistics.presentClasses + statistics.lateClasses;
  statistics.absentClasses = statistics.totalClasses - statistics.attendedClasses;
  statistics.attendancePercentage = statistics.totalClasses ? Math.round(statistics.attendedClasses / statistics.totalClasses * 100) : 0;
  const coverage = { scope: 'known_frozen_rosters', timezone: 'Asia/Kolkata',
    legacyRecords: result?.coverage[0]?.legacyRecords || 0, orphanRecords: result?.coverage[0]?.orphanRecords || 0, legacyCohortLectures };
  coverage.hasUnknownHistory = Boolean(coverage.legacyRecords || coverage.orphanRecords || legacyCohortLectures);
  return { attendance: result?.attendance || [], statistics, coverage,
    pagination: pagination(options, result?.count[0]?.count || 0) };
}

export async function teacherReport(actor, query) {
  const options = reportOptions(query);
  const match = { teacherId: actor._id, status: 'completed', ...lectureFilters(options) };
  const pipeline = [ { $match: match }, attendanceLookup(),
    { $set: { known: { $eq: [{ $type: '$rosterFrozenAt' }, 'date'] }, eligible: { $ifNull: ['$roster.studentId', []] } } },
    { $set: { records: { $filter: { input: '$records', as: 'row', cond: { $or: [ { $not: ['$known'] }, { $in: ['$$row.studentId', '$eligible'] } ] } } } } },
    { $set: { present: { $size: { $filter: { input: '$records', as: 'row', cond: { $eq: ['$$row.status', 'present'] } } } },
      late: { $size: { $filter: { input: '$records', as: 'row', cond: { $eq: ['$$row.status', 'late'] } } } }, total: { $size: '$eligible' } } },
    { $facet: {
      report: [{ $sort: { date: -1, _id: -1 } }, { $skip: (options.page - 1) * options.limit }, { $limit: options.limit },
        { $project: { _id: 0, lecture: { id: '$_id', name: '$lectureName', subject: '$subject', class: '$class', section: '$section', date: '$date', deletedAt: '$deletedAt' },
          attendance: { present: '$present', late: '$late',
            total: { $cond: ['$known', '$total', null] }, absent: { $cond: ['$known', { $max: [0, { $subtract: ['$total', { $add: ['$present', '$late'] }] }] }, null] },
            percentage: { $cond: ['$known', { $cond: [{ $gt: ['$total', 0] }, { $floor: { $add: [{ $multiply: [{ $divide: [{ $add: ['$present', '$late'] }, '$total'] }, 100] }, 0.5] } }, 0] }, null] },
          }, coverage: { $cond: ['$known', 'frozen_roster', 'unknown_roster'] } } }],
      summary: [{ $group: { _id: null, totalLectures: { $sum: 1 }, coveredLectures: { $sum: { $cond: ['$known', 1, 0] } },
        totalOpportunities: { $sum: { $cond: ['$known', '$total', 0] } }, attended: { $sum: { $cond: ['$known', { $add: ['$present', '$late'] }, 0] } } } }],
    } },
  ];
  const [[result], unique] = await Promise.all([Lecture.aggregate(pipeline), Lecture.aggregate([
    { $match: { ...match, rosterFrozenAt: { $type: 'date' } } }, { $unwind: '$roster' }, { $group: { _id: '$roster.studentId' } }, { $count: 'count' },
  ])]);
  const row = result?.summary[0];
  const summary = { totalLectures: row?.totalLectures || 0, totalStudents: unique[0]?.count || 0,
    totalOpportunities: row?.totalOpportunities || 0, attended: row?.attended || 0, coveredLectures: row?.coveredLectures || 0 };
  summary.averageAttendance = summary.totalOpportunities ? Math.round(summary.attended / summary.totalOpportunities * 100) :
    summary.totalLectures && !summary.coveredLectures ? null : 0;
  return { report: result?.report || [], summary, pagination: pagination(options, summary.totalLectures),
    coverage: { timezone: 'Asia/Kolkata', unknownRosterLectures: summary.totalLectures - summary.coveredLectures } };
}

export { boundaryReview } from './attendanceBoundary.js';
