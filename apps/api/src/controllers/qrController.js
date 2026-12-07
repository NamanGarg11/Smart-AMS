import { logFailure } from '../utils/errors.js';
import { refreshOwnedQR, stopOwnedQR, ownedQRStatus } from '../services/qrService.js';
import { sendTransactionFailure } from '../utils/transactions.js';

// @desc    Refresh QR token (called every 6 seconds)
// @route   POST /api/qr/refresh/:sessionId
// @access  Private (Teachers only)
export const refreshQRToken = async (req, res) => {
  try {
    const newQRData = await refreshOwnedQR({ sessionId: req.params.sessionId, actorId: req.user._id });

    res.json({
      success: true,
      message: 'QR token refreshed successfully',
      data: newQRData
    });

  } catch (error) {
    if (error.code === 'QR_ACCESS_REJECTED') return res.status(error.status).json({ success: false, message: error.message });
    if (sendTransactionFailure(res, error)) return;
    logFailure(req, 'Refresh QR token failed', error);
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
    await stopOwnedQR({ sessionId: req.params.sessionId, actorId: req.user._id });

    res.json({
      success: true,
      message: 'QR session stopped successfully'
    });

  } catch (error) {
    if (error.code === 'QR_ACCESS_REJECTED') return res.status(error.status).json({ success: false, message: error.message });
    if (sendTransactionFailure(res, error)) return;
    logFailure(req, 'Stop QR session failed', error);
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
    const data = await ownedQRStatus({ sessionId: req.params.sessionId, actorId: req.user._id });
    res.set('Cache-Control', 'no-store').json({ success: true, data });

  } catch (error) {
    if (error.code === 'QR_ACCESS_REJECTED') return res.status(error.status).json({ success: false, message: error.message });
    if (sendTransactionFailure(res, error)) return;
    logFailure(req, 'Get QR status failed', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching QR status'
    });
  }
};
