import { Attendance, QRSession } from '../models/index.js';

export const liveQrFilter = (now = new Date()) => ({
  isActive: true, startTime: { $lte: now }, endTime: { $gt: now },
  $or: [{ protocol: 'hmac-v1' }, { protocol: { $ne: 'hmac-v1' }, startTime: { $gt: new Date(now.getTime() - 60000) } }],
});

// Keep the legacy present-only field while exposing roster-backed attended counts.
export async function withAttendanceCounts(lectures) {
  if (!lectures.length) return [];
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
    const known = Boolean(lecture.rosterFrozenAt);
    const totalStudents = known ? (lecture.roster || []).length : lecture.totalStudents;
    const count = byLecture.get(lecture.id) || { present: 0, late: 0 };
    const attendedStudents = count.present + count.late;
    const session = live.get(lecture.id);
    return {
      ...Object.fromEntries(Object.entries(lecture.toObject()).filter(([key]) => key !== 'roster')),
      totalStudents, presentStudents: count.present, lateStudents: count.late, attendedStudents,
      ...(known ? { absentStudents: Math.max(0, totalStudents - attendedStudents) } : {}),
      attendancePercentage: known ? totalStudents ? Math.round(attendedStudents / totalStudents * 100) : 0 : null,
      rosterCoverage: known ? 'frozen' : 'unknown',
      qrSessionActive: Boolean(session), activeQrSessionId: session?.sessionId || null,
      qrSessionStartTime: session?.startTime || null, qrSessionEndTime: session?.endTime || null,
    };
  });
}
