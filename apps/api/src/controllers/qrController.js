import { generateNewToken, stopQRSession, displaySession } from '../utils/qrGenerator.js';
import { QRSession, Attendance } from '../models/index.js';
import SessionEvidence from '../models/SessionEvidence.js';
import { sendTransactionFailure } from '../utils/transactions.js';

// Match the existing Stop policy before reading or mutating live token data.
const findOwnedSession = async (req, res) => {
  let session = await QRSession.findOne({ sessionId: req.params.sessionId })
    .populate('lectureId', 'teacherId lectureName class section');
  if (!session) {
    const evidence = await SessionEvidence.findById(req.params.sessionId).populate('lectureId', 'teacherId lectureName class section');
    if (evidence) session = { ...evidence.toObject(), lectureId: evidence.lectureId, sessionId: evidence._id,
      isActive: false, endTime: evidence.expiresAt };
  }
  if (!session || !session.lectureId) {
    res.status(404).json({ success: false, message: 'QR session not found' });
    return null;
  }
  if (session.lectureId.teacherId.toString() !== req.user._id.toString()) {
    res.status(403).json({ success: false, message: 'Access denied' });
    return null;
  }
  return session;
};

// @desc    Refresh QR token (called every 6 seconds)
// @route   POST /api/qr/refresh/:sessionId
// @access  Private (Teachers only)
export const refreshQRToken = async (req, res) => {
  try {
    const { sessionId } = req.params;

    if (!await findOwnedSession(req, res)) return;
    const newQRData = await generateNewToken(sessionId);

    res.json({
      success: true,
      message: 'QR token refreshed successfully',
      data: newQRData
    });

  } catch (error) {
    if (sendTransactionFailure(res, error)) return;
    console.error('Refresh QR token failed', { code: error.code || error.name });
    const ended = error.code === 'QR_SESSION_ENDED';
    if (!ended) res.set('Retry-After', '1');
    res.status(ended ? 400 : 503).json({
      success: false,
      message: ended ? 'QR session is not available' : 'QR refresh temporarily unavailable. Please retry.'
    });
  }
};

// @desc    Stop QR session
// @route   POST /api/qr/stop/:sessionId
// @access  Private (Teachers only)
export const stopQR = async (req, res) => {
  try {
    const { sessionId } = req.params;

    if (!await findOwnedSession(req, res)) return;

    await stopQRSession(sessionId);

    res.json({
      success: true,
      message: 'QR session stopped successfully'
    });

  } catch (error) {
    if (sendTransactionFailure(res, error)) return;
    console.error('Stop QR session failed', { code: error.code || error.name });
    res.status(500).json({
      success: false,
      message: 'Error stopping QR session'
    });
  }
};

// @desc    Get QR session status
// @route   GET /api/qr/status/:sessionId
// @access  Private (Teachers only)
export const getQRStatus = async (req, res) => {
  try {
    const { sessionId } = req.params;

    const session = await findOwnedSession(req, res);
    if (!session) return;

    const now = new Date();
    const active = session.isActive && now < session.endTime;
    if (session.isActive && !active) await stopQRSession(sessionId, 'expired');
    const display = active ? await displaySession(session, now.getTime()) : {};
    res.set('Cache-Control', 'no-store').json({ success: true, data: {
      ...display, currentToken: display.token, sessionId: session.sessionId, isActive: active,
      startTime: session.startTime, endTime: session.endTime, stoppedAt: session.stoppedAt,
      timeRemaining: active ? Math.max(0, session.endTime - now) : 0,
      scannedCount: await Attendance.countDocuments({ lectureId: session.lectureId._id, qrSessionId: session.sessionId }),
      lecture: session.lectureId,
    } });

  } catch (error) {
    if (sendTransactionFailure(res, error)) return;
    console.error('Get QR status failed', { code: error.code || error.name });
    res.status(500).json({
      success: false,
      message: 'Error fetching QR status'
    });
  }
};
