import { logFailure } from '../utils/errors.js';
import { Attendance, Lecture } from '../models/index.js';
import AttendanceAudit from '../models/AttendanceAudit.js';
import { reportOptions } from '../utils/reportQueries.js';
import { runTransaction, sendTransactionFailure } from '../utils/transactions.js';

const fail = (status, message) => Object.assign(new Error(message), { status });
const snapshot = row => row ? { status: row.status, revision: row.revision || 0, markedBy: row.markedBy, markedAt: row.markedAt } : null;

function input(body) {
  if (!body || Array.isArray(body) || typeof body !== 'object' ||
      Object.keys(body).some(key => !['status', 'reason', 'expectedRevision'].includes(key)) ||
      !['present', 'absent', 'late'].includes(body.status) || typeof body.reason !== 'string' ||
      body.reason.trim().length < 3 || body.reason.trim().length > 1000 ||
      !(body.expectedRevision === null || (Number.isSafeInteger(body.expectedRevision) && body.expectedRevision >= 0))) {
    throw fail(400, 'Provide a status, a reason of 3–1000 characters and the reviewed record revision');
  }
  return { ...body, reason: body.reason.trim() };
}

export async function overrideAttendance(req, res) {
  try {
    const { status, reason, expectedRevision } = input(req.body);
    const row = await runTransaction(Attendance.db, async session => {
      const lecture = await Lecture.findById(req.params.lectureId).session(session);
      if (!lecture) throw fail(404, 'Lecture not found');
      if (!lecture.teacherId.equals(req.user._id)) throw fail(403, 'Access denied');
      if (lecture.deletedAt || !['active', 'completed'].includes(lecture.status) || !lecture.rosterFrozenAt) {
        throw fail(409, 'This lecture has no editable frozen roster');
      }
      const student = lecture.roster.find(student => student.studentId.toString() === req.params.studentId);
      if (!student) throw fail(403, 'Student is not in this lecture\'s eligible roster');
      const key = { lectureId: lecture._id, studentId: student.studentId };
      const existing = await Attendance.findOne(key).session(session);
      if (existing ? expectedRevision !== (existing.revision || 0) : expectedRevision !== null) {
        throw fail(409, 'Attendance changed. Reload and review the current record before saving');
      }
      // Serialize rare teacher corrections with lecture deletion/lifecycle changes.
      const locked = await Lecture.updateOne({ _id: lecture._id, teacherId: req.user._id,
        deletedAt: null, status: { $in: ['active', 'completed'] } }, { $inc: { attendanceRevision: 1 } }, { session });
      if (!locked.matchedCount) throw fail(409, 'Lecture changed. Reload before saving');
      const before = snapshot(existing);
      const now = new Date();
      let corrected;
      if (existing) {
        corrected = await Attendance.findOneAndUpdate({ _id: existing._id,
          $or: [{ revision: expectedRevision }, ...(expectedRevision === 0 ? [{ revision: { $exists: false } }] : [])] },
        { $set: { status, markedBy: 'TEACHER_OVERRIDE', lastCorrectedAt: now, lastCorrectedBy: req.user._id },
          $inc: { revision: 1 } }, { new: true, runValidators: true, session });
        if (!corrected) throw fail(409, 'Attendance changed. Reload before saving');
      } else {
        [corrected] = await Attendance.create([{ ...key, studentName: student.name, studentEmployeeId: student.employeeId,
          lectureName: lecture.lectureName, class: lecture.class, section: lecture.section,
          teacherId: lecture.teacherId, teacherName: lecture.teacherName,
          status, source: 'TEACHER_OVERRIDE', markedBy: 'TEACHER_OVERRIDE', markedAt: now,
          revision: 1, lastCorrectedAt: now, lastCorrectedBy: req.user._id }], { session });
      }
      await AttendanceAudit.create([{ attendanceId: corrected._id, ...key, actorId: req.user._id,
        reason, requestId: req.id, before, after: snapshot(corrected), createdAt: now }], { session });
      return { id: corrected._id, status: corrected.status, source: corrected.source,
        revision: corrected.revision, lastCorrectedAt: corrected.lastCorrectedAt };
    });
    res.set('Cache-Control', 'no-store').json({ success: true, data: { attendance: row } });
  } catch (error) {
    if (sendTransactionFailure(res, error)) return;
    const conflict = error.code === 11000 && error.keyPattern?.studentId === 1 && error.keyPattern?.lectureId === 1;
    if (!error.status && !conflict) logFailure(req, 'Attendance correction failed', error);
    res.status(error.status || (conflict ? 409 : 500)).json({ success: false,
      message: error.status ? error.message : conflict ? 'Attendance changed. Reload before saving' : 'Unable to save attendance correction' });
  }
}

export async function getAttendanceAudit(req, res) {
  try {
    const lecture = await Lecture.findById(req.params.lectureId).select('teacherId');
    if (!lecture) throw fail(404, 'Lecture not found');
    if (!lecture.teacherId.equals(req.user._id)) throw fail(403, 'Access denied');
    const options = reportOptions(req.query);
    const filter = { lectureId: lecture._id, studentId: req.params.studentId };
    const [entries, total] = await Promise.all([
      AttendanceAudit.find(filter).sort({ createdAt: -1, _id: -1 }).skip((options.page - 1) * options.limit).limit(options.limit).lean(),
      AttendanceAudit.countDocuments(filter),
    ]);
    res.set('Cache-Control', 'no-store').json({ success: true, data: { entries,
      pagination: { current: options.page, pages: Math.ceil(total / options.limit), total } } });
  } catch (error) {
    res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'Unable to load attendance audit' });
  }
}
