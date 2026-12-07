import { trackWork } from '../middleware/workAdmission.js';
import express from 'express';
import {
  registerUser,
  loginUser,
  getUserProfile,
  logoutUser,
  getCsrf,
  logoutAll,
  listSessions,
  revokeSession
} from '../controllers/authController.js';
import { 
  validateUserRegistration,
  validateUserLogin
} from '../middleware/validation.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.param('sessionId', (req, res, next, id) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return res.status(400).json({ success: false, message: 'Invalid session ID' });
  next();
});
router.get('/csrf', trackWork(getCsrf));
router.get('/sessions', authenticateToken, trackWork(listSessions));
router.delete('/sessions/:sessionId', authenticateToken, trackWork(revokeSession));
router.post('/logout-all', authenticateToken, trackWork(logoutAll));

// @route   POST /api/auth/register
// @desc    Register new user
// @access  Public
router.post('/register', validateUserRegistration, trackWork(registerUser));

// @route   POST /api/auth/login
// @desc    Login user
// @access  Public
router.post('/login', validateUserLogin, trackWork(loginUser));

// @route   GET /api/auth/profile
// @desc    Get current user profile
// @access  Private
router.get('/profile', authenticateToken, trackWork(getUserProfile));

// @route   POST /api/auth/logout
// @desc    Logout user
// @access  Private
router.post('/logout', authenticateToken, trackWork(logoutUser));

export default router;
