import { trackWork } from '../middleware/workAdmission.js';
import express from 'express';
import {
  createLecture,
  getTeacherLectures,
  getStudentLectures,
  getLecture,
  updateLecture,
  deleteLecture,
  startQRSession
} from '../controllers/lectureController.js';
import { 
  authenticateToken, 
  authorizeRole 
} from '../middleware/auth.js';
import { validateLectureCreation } from '../middleware/validation.js';

const router = express.Router();

// All routes require authentication
router.use(authenticateToken);
router.param('id', (req, res, next, id) => {
  if (!/^[0-9a-f]{24}$/i.test(id)) return res.status(400).json({ success: false, message: 'Invalid lecture ID' });
  next();
});

// @route   POST /api/lectures
// @desc    Create new lecture
// @access  Private (Teachers only)
router.post('/', authorizeRole('teacher'), validateLectureCreation, trackWork(createLecture));

// @route   GET /api/lectures
// @desc    Get teacher's lectures
// @access  Private (Teachers only)
router.get('/', authorizeRole('teacher'), trackWork(getTeacherLectures));

// @route   GET /api/lectures/student
// @desc    Get student's lectures
// @access  Private (Students only)
router.get('/student', authorizeRole('student'), trackWork(getStudentLectures));

// @route   GET /api/lectures/:id
// @desc    Get single lecture
// @access  Private
router.get('/:id', trackWork(getLecture));

// @route   PUT /api/lectures/:id
// @desc    Update lecture
// @access  Private (Teachers only)
router.put('/:id', authorizeRole('teacher'), trackWork(updateLecture));

// @route   DELETE /api/lectures/:id
// @desc    Delete lecture
// @access  Private (Teachers only)
router.delete('/:id', authorizeRole('teacher'), trackWork(deleteLecture));

// @route   POST /api/lectures/:id/start-qr
// @desc    Start QR session for lecture
// @access  Private (Teachers only)
router.post('/:id/start-qr', authorizeRole('teacher'), trackWork(startQRSession));

export default router;
