import { trackWork } from '../middleware/workAdmission.js';
import express from 'express';
import {
  refreshQRToken,
  stopQR,
  getQRStatus
} from '../controllers/qrController.js';
import { authenticateToken, authorizeRole } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authenticateToken);
router.param('sessionId', (req, res, next, id) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return res.status(400).json({ success: false, message: 'Invalid session ID' });
  }
  next();
});

// @route   POST /api/qr/refresh/:sessionId
// @desc    Refresh QR token
// @access  Private (Teachers only)
router.post('/refresh/:sessionId', authorizeRole('teacher'), trackWork(refreshQRToken));

// @route   POST /api/qr/stop/:sessionId
// @desc    Stop QR session
// @access  Private (Teachers only)
router.post('/stop/:sessionId', authorizeRole('teacher'), trackWork(stopQR));

// @route   GET /api/qr/status/:sessionId
// @desc    Get QR session status
// @access  Private (Teachers only)
router.get('/status/:sessionId', authorizeRole('teacher'), trackWork(getQRStatus));

export default router;
