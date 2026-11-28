import { Attendance } from '../models/index.js';

// Keep lecture response fields compatible while Attendance is the source of truth.
export async function withAttendanceCounts(lectures) {
  if (!lectures.length) return [];
  const counts = await Attendance.aggregate([
    { $match: { lectureId: { $in: lectures.map(lecture => lecture._id) }, status: 'present' } },
    { $group: { _id: '$lectureId', count: { $sum: 1 } } },
  ]);
  const byLecture = new Map(counts.map(row => [row._id.toString(), row.count]));
  return lectures.map(lecture => ({
    ...Object.fromEntries(Object.entries(lecture.toObject()).filter(([key]) => key !== 'roster')), presentStudents: byLecture.get(lecture._id.toString()) || 0,
  }));
}
