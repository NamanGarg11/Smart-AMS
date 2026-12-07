import { logFailure } from '../utils/errors.js';
import { Lecture } from '../models/index.js';
import AttendanceAudit from '../models/AttendanceAudit.js';
import { correctAttendance } from '../services/attendanceCorrectionService.js';
import { reportOptions } from '../utils/reportQueries.js';
import { sendTransactionFailure } from '../utils/transactions.js';

const fail = (status, message) => Object.assign(new Error(message), { status });

export async function overrideAttendance(req, res) {
  try {
    const row = await correctAttendance({ actorId: req.user._id, lectureId: req.params.lectureId,
      studentId: req.params.studentId, submittedBody: req.body, requestId: req.id });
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
