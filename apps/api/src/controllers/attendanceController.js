import { logFailure } from '../utils/errors.js';
import { Attendance, Lecture, User } from '../models/index.js';
import { parseQRData, validateQRScan } from '../utils/qrGenerator.js';
import { isEligibleStudent } from '../utils/sessionLifecycle.js';
import SessionEvidence from '../models/SessionEvidence.js';
import { studentReport, teacherReport, boundaryReview } from '../utils/reportQueries.js';
import { planAttendance } from '../utils/attendancePlanner.ts';
import { serializeAttendanceMark } from '../utils/attendanceMark.ts';

// @desc    Mark attendance by scanning QR code
// @route   POST /api/attendance/mark
// @access  Private (Students only)
export const markAttendance = async (req, res) => {
  try {
    const { qrData } = req.body;
    const studentId = req.user._id;

    // Validate user is a student
    if (req.user.role !== 'student') {
      return res.status(403).json({
        success: false,
        message: 'Only students can mark attendance'
      });
    }

    const scan = parseQRData(qrData);
    if (!scan) return res.status(400).json({ success: false, message: 'Invalid QR code format' });

    // Parsed identifiers permit recovery of an existing own record, never a new acceptance.
    const lecture = await Lecture.findById(scan.lectureId);
    if (!lecture) return res.status(404).json({ success: false, message: 'Lecture not found' });
    if (!isEligibleStudent(lecture, req.user)) {
      return res.status(403).json({ success: false, message: 'You are not enrolled in this class/section' });
    }
    const key = { studentId, lectureId: lecture._id };
    const respond = (attendance, alreadyMarked) => res.json({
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
    const existing = await Attendance.findOne(key);
    if (existing) return respond(existing, true);

    let validation = await validateQRScan(qrData);
    if (validation.valid && Date.now() - validation.acceptedAt.getTime() > 2000) validation = await validateQRScan(qrData);
    if (!validation.valid) return res.status(400).json({ success: false, message: validation.message });
    const acceptedAt = validation.acceptedAt;
    let attendance;
    try {
      // The unique student/lecture index arbitrates concurrent retries. No shared scan writes.
      attendance = await Attendance.create({
        ...key, studentName: req.user.name, studentEmployeeId: req.user.employeeId,
        lectureName: lecture.lectureName, class: lecture.class, section: lecture.section,
        teacherId: lecture.teacherId, teacherName: lecture.teacherName,
        status: 'present', markedAt: acceptedAt, acceptedAt, markedBy: 'QR_SCAN',
        source: 'QR_SCAN', qrProtocol: validation.session.protocol, qrSessionId: validation.session.sessionId,
        qrKeyId: validation.session.keyId, qrSlot: validation.scan.slot,
        ipAddress: req.ip, userAgent: req.get('User-Agent')
      });
    } catch (error) {
      if (error.code !== 11000 || error.keyPattern?.studentId !== 1 || error.keyPattern?.lectureId !== 1) throw error;
      const winner = await Attendance.findOne(key);
      if (!winner) throw error;
      return respond(winner, true);
    }
    return respond(attendance, false);

  } catch (error) {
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
    const target = req.params.studentId ? await User.findById(req.params.studentId).select('class section').lean() : req.user;
    const data = await studentReport(req.user, target || { _id: req.params.studentId }, req.query);
    res.set('Cache-Control', 'no-store').json({ success: true, data });
  } catch (error) {
    logFailure(req, 'Student report failed', error);
    res.status(error.status || 500).json({ success: false, message: error.status === 400 ? 'Invalid report filters' : 'Error fetching attendance records' });
  }
};

export const getLectureAttendance = async (req, res) => {
  try {
    const lecture = await Lecture.findById(req.params.lectureId);
    if (!lecture) return res.status(404).json({ success: false, message: 'Lecture not found' });
    if (!lecture.teacherId.equals(req.user._id)) return res.status(403).json({ success: false, message: 'Access denied' });
    const records = await Attendance.find({ lectureId: lecture._id }).lean();
    const evidence = await SessionEvidence.find({ _id: { $in: records.map(row => row.qrSessionId) } }).lean();
    const bySession = new Map(evidence.map(row => [row._id, row]));
    const byStudent = new Map(records.map(row => [row.studentId.toString(), row]));
    const known = Boolean(lecture.rosterFrozenAt);
    const roster = known ? lecture.roster : records.map(row => ({ studentId: row.studentId,
      name: row.studentName, employeeId: row.studentEmployeeId, email: null }));
    const attendance = roster.map(student => {
      const record = byStudent.get(student.studentId.toString());
      return { student: { id: student.studentId, name: student.name, employeeId: student.employeeId, email: student.email },
        status: record?.status || 'absent', markedAt: record?.markedAt || null, markedBy: record?.markedBy || null,
        revision: record ? record.revision || 0 : null,
        lastCorrectedAt: record?.lastCorrectedAt || null,
        boundaryReview: boundaryReview(record, bySession.get(record?.qrSessionId)) };
    });
    const presentCount = attendance.filter(row => row.status === 'present').length;
    const lateCount = attendance.filter(row => row.status === 'late').length;
    const totalStudents = known ? roster.length : null;
    const statistics = { totalStudents, presentCount, lateCount, attendedCount: presentCount + lateCount,
      absentCount: known ? attendance.filter(row => row.status === 'absent').length : null,
      attendancePercentage: known ? roster.length ? Math.round((presentCount + lateCount) / roster.length * 100) : 0 : null };
    const eligible = new Set(roster.map(row => row.studentId.toString()));
    res.set('Cache-Control', 'no-store').json({ success: true, data: {
      lecture: { id: lecture._id, lectureName: lecture.lectureName, subject: lecture.subject, class: lecture.class,
        section: lecture.section, date: lecture.date, startTime: lecture.startTime, endTime: lecture.endTime, deletedAt: lecture.deletedAt },
      attendance, statistics, features: { attendanceOverridesEnabled: req.app.locals.features.attendanceOverrides && known &&
        !lecture.deletedAt && ['active', 'completed'].includes(lecture.status) }, coverage: { roster: known ? 'frozen' : 'unknown',
        unexpectedAttendanceRows: records.filter(row => !eligible.has(row.studentId.toString())).length,
        boundaryReviewCount: attendance.filter(row => row.boundaryReview === 'needs_review').length },
    } });
  } catch (error) {
    logFailure(req, 'Lecture roster failed', error);
    res.status(500).json({ success: false, message: 'Error fetching lecture attendance' });
  }
};

export const getAttendanceReport = async (req, res) => {
  try {
    const data = await teacherReport(req.user, req.query);
    res.set('Cache-Control', 'no-store').json({ success: true, data });
  } catch (error) {
    logFailure(req, 'Teacher report failed', error);
    res.status(error.status || 500).json({ success: false, message: error.status === 400 ? 'Invalid report filters' : 'Error generating attendance report' });
  }
};

export const getAttendancePlanner = async (req, res) => {
  try {
    // Client-supplied identities/counts never establish the historical input.
    const report = await studentReport(req.user, req.user, { subject: req.query.subject, limit: '1' });
    // A subject filter cannot classify orphaned or unknown historical enrollment.
    // Conservatively withhold advice if the student's unfiltered history has gaps.
    const baseline = req.query.subject ? await studentReport(req.user, req.user, { limit: '1' }) : report;
    const coverage = { ...report.coverage,
      hasUnknownHistory: report.coverage.hasUnknownHistory || baseline.coverage.hasUnknownHistory };
    const forecast = planAttendance({ attended: report.statistics.attendedClasses,
      total: report.statistics.totalClasses, targetPercent: req.query.targetPercent,
      remainingClasses: req.query.remainingClasses, hasUnknownHistory: coverage.hasUnknownHistory });
    res.set('Cache-Control', 'no-store').json({ success: true, data: { forecast, coverage,
      assumptions: ['Completed eligible lectures only', 'Present and late count as attended',
        'The remaining-class count is your hypothetical scenario, not a verified schedule',
        'Forecast only; follow your institution\'s attendance rules'] } });
  } catch (error) {
    logFailure(req, 'Attendance planner failed', error);
    res.status(error.status || 500).json({ success: false,
      message: error.status === 400 ? 'Enter a valid target, subject and whole remaining-class count' : 'Unable to calculate attendance forecast' });
  }
};
