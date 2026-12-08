import { logFailure } from '../utils/errors.js';
import { correctAttendance } from '../services/attendanceCorrectionService.ts';
import { attendanceAuditReport } from '../services/attendanceReportService.ts';
import { sendTransactionFailure } from '../utils/transactions.js';

export async function overrideAttendance(req, res) {
  try {
    const row = await correctAttendance({ actorId: req.user._id, lectureId: req.params.lectureId,
      studentId: req.params.studentId, submittedBody: req.body, requestId: req.id, features: req.app.locals.features });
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
    const data = await attendanceAuditReport({ actorId: req.user._id, lectureId: req.params.lectureId,
      studentId: req.params.studentId, query: req.query });
    res.set('Cache-Control', 'no-store').json({ success: true, data });
  } catch (error) {
    const expected = ['REPORT_ACCESS_REJECTED', 'REPORT_QUERY_REJECTED'].includes(error.code);
    res.status(expected ? error.status : 500).json({ success: false, message: expected ? error.message : 'Unable to load attendance audit' });
  }
}
