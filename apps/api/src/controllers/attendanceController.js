import { logFailure } from '../utils/errors.js';
import { recordAttendance } from '../services/attendanceService.js';
import { studentAttendanceReport, lectureAttendanceReport, teacherAttendanceReport, attendancePlannerReport } from '../services/attendanceReportService.js';
import { serializeAttendanceMark } from '../utils/attendanceMark.ts';

// @desc    Mark attendance by scanning QR code
// @route   POST /api/attendance/mark
// @access  Private (Students only)
export const markAttendance = async (req, res) => {
  try {
    const { attendance, lecture, alreadyMarked } = await recordAttendance({
      student: req.user, qrData: req.body.qrData, ipAddress: req.ip, userAgent: req.get('User-Agent')
    });
    return res.json({
      success: true,
      alreadyMarked,
      message: alreadyMarked ? 'Attendance already recorded for this lecture' :
        `Attendance marked successfully! Marked by ${lecture.teacherName}`,
      data: {
        attendance: serializeAttendanceMark(attendance),
        lecture: { lectureName: lecture.lectureName, subject: lecture.subject,
          teacherName: lecture.teacherName, date: lecture.date, startTime: lecture.startTime }
      }
    });
  } catch (error) {
    if (error.code === 'ATTENDANCE_REJECTED') {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    logFailure(req, 'Mark attendance failed', error);
    res.status(error.code === 'QR_VALIDATION_STALE' ? 400 : 500).json({
      success: false,
      message: error.code === 'QR_VALIDATION_STALE' ? 'QR validation expired; scan the latest code' : 'Error marking attendance'
    });
  }
};

// Reports preserve familiar response fields; coverage describes historical roster gaps.
export const getStudentAttendance = async (req, res) => {
  try {
    const data = await studentAttendanceReport({ actor: req.user, studentId: req.params.studentId, query: req.query });
    res.set('Cache-Control', 'no-store').json({ success: true, data });
  } catch (error) {
    logFailure(req, 'Student report failed', error);
    res.status(error.code === 'REPORT_QUERY_REJECTED' ? 400 : 500).json({ success: false, message: error.code === 'REPORT_QUERY_REJECTED' ? 'Invalid report filters' : 'Error fetching attendance records' });
  }
};

export const getLectureAttendance = async (req, res) => {
  try {
    const data = await lectureAttendanceReport({ actorId: req.user._id, lectureId: req.params.lectureId,
      attendanceOverrides: req.app.locals.features.attendanceOverrides });
    res.set('Cache-Control', 'no-store').json({ success: true, data });

  } catch (error) {
    if (error.code === 'REPORT_ACCESS_REJECTED') return res.status(error.status).json({ success: false, message: error.message });
    logFailure(req, 'Lecture roster failed', error);
    res.status(500).json({ success: false, message: 'Error fetching lecture attendance' });
  }
};

export const getAttendanceReport = async (req, res) => {
  try {
    const data = await teacherAttendanceReport({ actor: req.user, query: req.query });
    res.set('Cache-Control', 'no-store').json({ success: true, data });
  } catch (error) {
    logFailure(req, 'Teacher report failed', error);
    res.status(error.code === 'REPORT_QUERY_REJECTED' ? 400 : 500).json({ success: false, message: error.code === 'REPORT_QUERY_REJECTED' ? 'Invalid report filters' : 'Error generating attendance report' });
  }
};

export const getAttendancePlanner = async (req, res) => {
  try {
    const data = await attendancePlannerReport({ actor: req.user, query: req.query });
    res.set('Cache-Control', 'no-store').json({ success: true, data });

  } catch (error) {
    logFailure(req, 'Attendance planner failed', error);
    res.status(error.code === 'REPORT_QUERY_REJECTED' ? 400 : 500).json({ success: false,
      message: error.code === 'REPORT_QUERY_REJECTED' ? 'Enter a valid target, subject and whole remaining-class count' : 'Unable to calculate attendance forecast' });
  }
};
