import { trackWork } from './workAdmission.js';
import { logFailure, sendServerFailure } from '../utils/errors.js';
import { User } from '../models/index.js';
import AuthSession from '../models/AuthSession.js';
import { readSession, credentialTag, touchSession } from '../utils/browserSessions.js';
import { limitAuthenticatedRequest } from './requestLimits.js';

// Compatibility export name; bearer/JWT verification has been retired.
export const authenticateToken = trackWork(async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  try {
    const context = await readSession(req);
    if (!context?.record.userId) return res.status(401).json({ success: false, message: 'Sign in is required' });
    const user = await User.findById(context.record.userId);
    if (!user || !user.isActive || (user.sessionVersion || 0) !== context.record.sessionVersion ||
        credentialTag(user) !== context.record.credentialTag) {
      await AuthSession.updateOne({ _id: context.record._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
      return res.status(401).json({ success: false, message: 'Session is no longer valid. Sign in again' });
    }
    req.user = user;
    if (!await limitAuthenticatedRequest(req, res)) return;
    await touchSession(req, res, context);
    req.authSession = context.record;
    next();
  } catch (error) {
    logFailure(req, 'Session authority unavailable', error);
    res.status(503).json({ success: false, message: 'Session service temporarily unavailable' });
  }
});

// Keep your other middleware functions unchanged...
export const authorizeRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Access denied. Please authenticate first.'
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. ${req.user.role}s are not allowed to access this resource.`
      });
    }

    next();
  };
};

export const authorizeClassAccess = (req, res, next) => {
  try {
    const { class: reqClass, section: reqSection } = req.body;
    const user = req.user;

    if (user.role === 'teacher') {
      return next();
    }

    if (user.role === 'student') {
      if (user.class !== reqClass || user.section !== reqSection) {
        return res.status(403).json({
          success: false,
          message: 'Access denied. You can only access your own class/section.'
        });
      }
    }

    next();
  } catch (error) {
    sendServerFailure(req, res, 'Class authorization failed', error, 'Authorization error');
  }
};
