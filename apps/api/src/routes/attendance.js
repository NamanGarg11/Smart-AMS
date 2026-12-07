import { trackWork } from '../middleware/workAdmission.js';
import express from 'express';
import {
  markAttendance,
  getStudentAttendance,
  getLectureAttendance,
  getAttendanceReport,
  getAttendancePlanner
} from '../controllers/attendanceController.js';
import { 
  authenticateToken, 
  authorizeRole 
} from '../middleware/auth.js';
import { body } from 'express-validator';
import { handleValidationErrors } from '../middleware/validation.js';
import { overrideAttendance, getAttendanceAudit } from '../controllers/overrideController.js';

const router = express.Router();
for (const param of ['studentId', 'lectureId']) router.param(param, (req, res, next, value) => {
  if (!/^[0-9a-f]{24}$/i.test(value)) return res.status(400).json({ success: false, message: 'Invalid resource ID' });
  next();
});

// All routes require authentication
router.use(authenticateToken);

// Validation for attendance marking
const validateAttendanceMarking = [
  body('qrData')
    .isString()
    .withMessage('QR data must be a string')
    .bail()
    .notEmpty()
    .withMessage('QR data is required')
    .isLength({ min: 10, max: 4096 })
    .withMessage('Invalid QR data format'),
  handleValidationErrors
];

// @route   POST /api/attendance/mark
// @desc    Mark attendance by scanning QR code
// @access  Private (Students only)
router.post('/mark', authorizeRole('student'), validateAttendanceMarking, trackWork(markAttendance));
router.get('/planner', authorizeRole('student'), trackWork(getAttendancePlanner));

// @route   GET /api/attendance/student
// @desc    Get current student's attendance
// @access  Private (Students only)
router.get('/student', authorizeRole('student'), trackWork(getStudentAttendance));

// @route   GET /api/attendance/student/:studentId
// @desc    Get specific student's attendance (for teachers)
// @access  Private (Teachers only)
router.get('/student/:studentId', authorizeRole('teacher'), trackWork(getStudentAttendance));

// @route   GET /api/attendance/lecture/:lectureId
// @desc    Get attendance for a specific lecture
// @access  Private (Teachers only)
router.get('/lecture/:lectureId', authorizeRole('teacher'), trackWork(getLectureAttendance));
router.put('/lecture/:lectureId/student/:studentId/override', authorizeRole('teacher'), (req, res, next) => {
  if (!req.app.locals.features.attendanceOverrides) return res.status(404).json({ success: false, message: 'Attendance corrections are not enabled' });
  next();
}, trackWork(overrideAttendance));
router.get('/lecture/:lectureId/student/:studentId/audit', authorizeRole('teacher'), trackWork(getAttendanceAudit));

// @route   GET /api/attendance/report
// @desc    Get attendance report for teacher
// @access  Private (Teachers only)
router.get('/report', authorizeRole('teacher'), trackWork(getAttendanceReport));

// @route   GET /api/attendance/qr/:sessionId
// @desc    Retired student token retrieval (approved Q4 policy)
// @access  Private (Students only)
router.get('/qr/:sessionId', authorizeRole('student'), (req, res) => {
  res.status(403).json({ success: false, message: 'Students cannot retrieve live QR tokens' });
});

export default router;
