import { Attendance, Lecture, QRSession } from '../models/index.js';
import { Types } from 'mongoose';

export const liveQrFilter = (now = new Date()) => ({
  isActive: true, startTime: { $lte: now }, endTime: { $gt: now },
  $or: [{ protocol: 'hmac-v1' }, { protocol: { $ne: 'hmac-v1' }, startTime: { $gt: new Date(now.getTime() - 60000) } }],
});

// Rank the entire filtered collection in Mongo; only hydrate the bounded page.
export async function attendanceSortedLectures(filter, page, limit) {
  const ids = await Lecture.aggregate([
    { $match: filter },
    { $project: { date: 1, startTime: 1, rosterFrozenAt: 1, total: { $size: { $ifNull: ['$roster', []] } },
      eligible: { $ifNull: ['$roster.studentId', []] } } },
    { $lookup: { from: 'attendances', let: { lecture: '$_id', eligible: '$eligible' }, pipeline: [
      { $match: { status: { $in: ['present', 'late'] }, $expr: { $and: [
        { $eq: ['$lectureId', '$$lecture'] }, { $in: ['$studentId', '$$eligible'] },
      ] } } },
      { $count: 'count' },
    ], as: 'attended' } },
    { $set: { percentage: { $cond: [{ $ifNull: ['$rosterFrozenAt', false] },
      { $cond: [{ $gt: ['$total', 0] },
        // Match the DTO's Math.round for nonnegative percentages, including .5 ties.
        { $floor: { $add: [{ $multiply: [{ $divide: [
          { $ifNull: [{ $arrayElemAt: ['$attended.count', 0] }, 0] }, '$total',
        ] }, 100] }, 0.5] } }, 0] }, null] } } },
    { $sort: { percentage: -1, date: -1, startTime: -1, _id: -1 } },
    { $skip: (page - 1) * limit }, { $limit: limit }, { $project: { _id: 1 } },
  ]);
  // These reads are not a snapshot; concurrent corrections/deletions can change a page.
  const lectures = await Lecture.find({ ...filter, _id: { $in: ids.map(row => row._id) } });
  const byId = new Map(lectures.map(lecture => [lecture.id, lecture]));
  return ids.map(row => byId.get(row._id.toString())).filter(Boolean);
}

// Keep the legacy present-only field while exposing roster-backed attended counts.
export async function withAttendanceCounts(lectures) {
  if (!lectures.length) return [];
  lectures = lectures.map(lecture => {
    if (typeof lecture.toObject === 'function') return lecture;
    const { roster, ...metadata } = lecture;
    // Preserve Mongoose's scalar/date/default casts without creating every
    // embedded identity. Rare legacy roster IDs still need their original cast.
    const castRoster = roster != null && (!Array.isArray(roster) || roster.some(member =>
      member?.studentId != null && !(member.studentId instanceof Types.ObjectId)));
    const cast = Lecture.hydrate(castRoster ? lecture : metadata).toObject();
    return castRoster ? cast : { ...cast, roster };
  });
  const scope = lectures.map(lecture => ({ lectureId: lecture._id,
    ...(lecture.rosterFrozenAt ? { studentId: { $in: (lecture.roster || []).map(row => row.studentId) } } : {}),
  }));
  const [counts, sessions] = await Promise.all([
    Attendance.aggregate([
      { $match: { $or: scope, status: { $in: ['present', 'late'] } } },
      { $group: { _id: { lectureId: '$lectureId', status: '$status' }, count: { $sum: 1 } } },
    ]),
    QRSession.find({ lectureId: { $in: lectures.map(lecture => lecture._id) }, ...liveQrFilter() })
      .select('lectureId sessionId startTime endTime').lean(),
  ]);
  const byLecture = new Map();
  for (const row of counts) {
    const id = row._id.lectureId.toString();
    const count = byLecture.get(id) || { present: 0, late: 0 };
    count[row._id.status] = row.count;
    byLecture.set(id, count);
  }
  const live = new Map(sessions.map(row => [row.lectureId.toString(), row]));
  return lectures.map(lecture => {
    const data = typeof lecture.toObject === 'function' ? lecture.toObject() : lecture;
    const id = lecture._id.toString();
    const known = Boolean(lecture.rosterFrozenAt);
    const totalStudents = known ? (lecture.roster || []).length : data.totalStudents;
    const count = byLecture.get(id) || { present: 0, late: 0 };
    const attendedStudents = count.present + count.late;
    const session = live.get(id);
    return {
      ...Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'roster' && key !== 'identityDay')),
      totalStudents, presentStudents: count.present, lateStudents: count.late, attendedStudents,
      ...(known ? { absentStudents: Math.max(0, totalStudents - attendedStudents) } : {}),
      attendancePercentage: known ? totalStudents ? Math.round(attendedStudents / totalStudents * 100) : 0 : null,
      rosterCoverage: known ? 'frozen' : 'unknown',
      qrSessionActive: Boolean(session), activeQrSessionId: session?.sessionId || null,
      qrSessionStartTime: session?.startTime || null, qrSessionEndTime: session?.endTime || null,
    };
  });
}
