import type { FilterQuery } from 'mongoose';
import type { Actor, ResourceId, Schema, QueryInput, LectureRecord, NativeQRStart, NativeLecture, NativeCreatedLecture, Pagination } from '../types/internal.ts';
import { lectureIdentityDay } from '../utils/lectureIdentity.js';
import { lectureValidationErrors, validLectureTimeRange } from '../middleware/validation.js';
import { Lecture, QRSession } from '../models/index.js';
import { startSession, isEligibleStudent } from '../utils/sessionLifecycle.js';
import { displaySession } from '../utils/qrGenerator.js';
import { withAttendanceCounts, liveQrFilter, attendanceSortedLectures } from '../utils/lectureAttendance.js';
import { reportOptions } from '../utils/reportQueries.js';
import { studentLectureQuery } from '../utils/studentLectureQuery.js';

const fail = (status: number, message: string, extra?: { errors: { field: string; message: string }[] }) => Object.assign(new Error(message), { code: 'LECTURE_REJECTED', status, ...extra });

export async function createLecture({ actor, body }: { actor: Actor; body: Schema['LectureInput'] }): Promise<NativeCreatedLecture> {
  const { lectureNumber, lectureName, subject, class: lectureClass, section, date, startTime, endTime } = body;
  if (actor.role !== 'teacher') throw fail(403, 'Only teachers can create lectures');
  // Include legacy non-midnight dates in the requested Asia/Kolkata calendar day.
  const { start, end } = reportOptions({ startDate: date, endDate: date });
  const existing = await Lecture.findOne({ teacherId: actor._id, lectureNumber, class: lectureClass, section,
    date: { $gte: new Date(start!), $lt: new Date(end!) } }, null, { collation: { locale: 'simple' } });
  if (existing) throw fail(400, 'Lecture with this number already exists for this class and date');
  const lecture = await Lecture.create({ lectureNumber, lectureName, subject, class: lectureClass, section,
    department: actor.department, teacherId: actor._id, teacherName: actor.name,
    date: new Date(date), startTime, endTime, status: 'scheduled' });
  return lecture.toJSON();
}

export async function listTeacherLectures({ actorId, query }: { actorId: ResourceId; query: QueryInput }): Promise<{ lectures: NativeLecture[]; summary: { totalLectures: number; activeSessions: number }; pagination: Pagination }> {
  if (Object.keys(query).some(key => !['page', 'limit', 'status', 'class', 'sortBy'].includes(key))) {
    throw fail(400, 'Invalid lecture filters');
  }
  const { page, limit, class: filterClass } = reportOptions(query);
  const { status, sortBy = 'date' } = query;
  if ((status !== undefined && (typeof status !== 'string' || !['scheduled', 'active', 'completed', 'cancelled'].includes(status))) ||
      typeof sortBy !== 'string' || !['date', 'status', 'attendance'].includes(sortBy)) {
    throw fail(400, 'Invalid lecture filters');
  }
  const filter: FilterQuery<LectureRecord> = { teacherId: actorId, deletedAt: null };
  if (status) filter.status = status;
  if (filterClass) filter.class = filterClass;
  const [lectures, total, active] = await Promise.all([
    sortBy === 'attendance' ? attendanceSortedLectures(filter, page, limit) : Lecture.find(filter).sort(sortBy === 'status' ? { status: 1, date: -1, startTime: -1, _id: -1 } : { date: -1, startTime: -1, _id: -1 })
      .limit(limit).skip((page - 1) * limit),
    Lecture.countDocuments(filter),
    QRSession.aggregate<{ count: number }>([
      { $match: liveQrFilter() },
      { $lookup: { from: 'lectures', localField: 'lectureId', foreignField: '_id', as: 'lecture' } },
      { $unwind: '$lecture' },
      { $match: Object.fromEntries(Object.entries(filter).map(([key, value]) => ['lecture.' + key, value])) },
      { $group: { _id: '$lectureId' } }, { $count: 'count' },
    ]),
  ]);
  return { lectures: await withAttendanceCounts(lectures),
    summary: { totalLectures: total, activeSessions: active[0]?.count || 0 },
    pagination: { current: page, pages: Math.ceil(total / limit), total } };
}

export async function listStudentLectures({ actor, query }: { actor: Actor; query: QueryInput }): Promise<{ lectures: NativeLecture[]; pagination: Pagination }> {
  const { filter, sort, page, limit, skip } = studentLectureQuery(actor, query);
  const [lectures, total] = await Promise.all([
    Lecture.find(filter).sort(sort).limit(limit).skip(skip)
      .select('-roster.name -roster.employeeId -roster.email').lean(), Lecture.countDocuments(filter),
  ]);
  return { lectures: await withAttendanceCounts(lectures), pagination: { current: page, pages: Math.ceil(total / limit), total } };
}

export async function getLecture({ actor, lectureId }: { actor: Actor; lectureId: ResourceId }): Promise<NativeLecture> {
  const lecture = await Lecture.findById(lectureId);
  if (!lecture || lecture.deletedAt) throw fail(404, 'Lecture not found');
  if (actor.role === 'teacher' && lecture.teacherId.toString() !== actor._id.toString()) throw fail(403, 'Access denied');
  if (actor.role === 'student' && !isEligibleStudent(lecture, actor)) throw fail(403, 'Access denied');
  return (await withAttendanceCounts([lecture]))[0];
}

export async function updateLecture({ actor, lectureId, body }: { actor: Actor; lectureId: ResourceId; body: Schema['LectureUpdateInput'] }): Promise<NativeLecture> {
  const lecture = await Lecture.findById(lectureId);
  if (!lecture || lecture.deletedAt) throw fail(404, 'Lecture not found');
  if (lecture.teacherId.toString() !== actor._id.toString()) throw fail(403, 'Access denied');
  if (lecture.status === 'active' || lecture.status === 'completed') throw fail(400, 'Cannot update active or completed lectures');
  const errors = lectureValidationErrors(body, true);
  if (errors.length) throw fail(400, 'Validation failed', { errors });
  if (!validLectureTimeRange(body.startTime ?? lecture.startTime, body.endTime ?? lecture.endTime)) {
    throw fail(400, 'End time must be later than start time');
  }
  const updated = await Lecture.findOneAndUpdate(
    { _id: lecture._id, teacherId: actor._id, deletedAt: null, status: { $nin: ['active', 'completed'] },
      startTime: lecture.startTime, endTime: lecture.endTime, date: lecture.date,
      lectureNumber: lecture.lectureNumber, class: lecture.class, section: lecture.section },
    { $set: { ...body, identityDay: lectureIdentityDay(body.date ?? lecture.date) } },
    { new: true, runValidators: true, collation: { locale: 'simple' } }
  );
  if (!updated) throw fail(409, 'Lecture changed; reload before updating');
  return (await withAttendanceCounts([updated]))[0];
}

export async function deleteLecture({ actor, lectureId }: { actor: Actor; lectureId: ResourceId }): Promise<void> {
  const lecture = await Lecture.findById(lectureId);
  if (!lecture || lecture.deletedAt) throw fail(404, 'Lecture not found');
  if (lecture.teacherId.toString() !== actor._id.toString()) throw fail(403, 'Access denied');
  if (lecture.status === 'active') throw fail(400, 'Cannot delete active lectures');
  const deleted = await Lecture.findOneAndUpdate({ _id: lecture._id, teacherId: actor._id, status: { $ne: 'active' }, deletedAt: null },
    { $set: { deletedAt: new Date(), ...(lecture.status === 'scheduled' ? { status: 'cancelled' } : {}) } });
  if (!deleted) throw fail(409, 'Lecture changed; reload before deleting');
}

export async function startLectureSession({ lectureId, actorId }: { lectureId: ResourceId; actorId: ResourceId }): Promise<{ reused: boolean; data: NativeQRStart }> {
  const result = await startSession(lectureId, actorId);
  if ('status' in result) throw fail(result.status, result.message);
  const display = await displaySession(result.session);
  return { reused: result.reused, data: { ...display, startTime: result.session.startTime, endTime: result.session.endTime,
    duration: 60000, refreshInterval: 6000, reused: result.reused } };
}
