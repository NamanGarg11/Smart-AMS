import QRCode from 'qrcode';
import { v4 as uuidv4 } from 'uuid';
import { QRSession, Lecture } from '../models/index.js';

// Generate new QR token (refreshes every 6 seconds)
export const generateNewToken = async (sessionId) => {
  try {
    const session = await QRSession.findOne({ sessionId, isActive: true });
    
    if (!session) {
      throw new Error('Session not found or inactive');
    }

    // Check if session has expired
    if (new Date() > session.endTime) {
      await QRSession.findByIdAndUpdate(session._id, { isActive: false });
      throw new Error('Session expired');
    }

    // Generate new token
    const newToken = uuidv4();
    const timestamp = new Date();

    // Update QR data with new token
    const qrDataObj = JSON.parse(session.qrData);
    qrDataObj.token = newToken;
    qrDataObj.timestamp = timestamp.getTime();
    
    const newQrData = JSON.stringify(qrDataObj);

    // Generate new QR code
    const qrCodeDataURL = await QRCode.toDataURL(newQrData, {
      errorCorrectionLevel: 'M',
      type: 'image/png',
      quality: 0.92,
      margin: 1,
      width: 256
    });

    // Update session with new token
    await QRSession.findByIdAndUpdate(session._id, {
      currentToken: newToken,
      tokenGeneratedAt: timestamp,
      qrData: newQrData
    });

    return {
      sessionId,
      qrCodeDataURL,
      qrData: newQrData,
      token: newToken,
      timestamp: timestamp.getTime()
    };

  } catch (error) {
    console.error('Generate token error:', error);
    throw error;
  }
};

// Bound every query input before using decoded QR identifiers.
export const parseQRData = qrData => {
  if (typeof qrData !== 'string' || qrData.length > 4096) return null;
  let scan;
  try { scan = JSON.parse(qrData); } catch { return null; }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!scan || Array.isArray(scan) || typeof scan !== 'object' ||
      typeof scan.sessionId !== 'string' || !uuid.test(scan.sessionId) ||
      typeof scan.lectureId !== 'string' || !/^[0-9a-f]{24}$/i.test(scan.lectureId) ||
      typeof scan.token !== 'string' || !uuid.test(scan.token) ||
      !Number.isSafeInteger(scan.timestamp) || scan.timestamp < 0) return null;
  return scan;
};

// Keep the existing UUID/current-token and six-second policy until Q2 is resolved.
export const validateQRScan = async qrData => {
  const scan = parseQRData(qrData);
  if (!scan) return { valid: false, message: 'Invalid QR code format' };
  const session = await QRSession.findOne({ sessionId: scan.sessionId, isActive: true });
  if (!session || session.lectureId.toString() !== scan.lectureId.toLowerCase()) {
    return { valid: false, message: 'Invalid or expired QR code' };
  }
  if (new Date() > session.endTime) return { valid: false, message: 'QR session has expired' };
  if (Date.now() - session.tokenGeneratedAt.getTime() > 6000) {
    return { valid: false, message: 'QR code has expired, please scan the latest code' };
  }
  if (session.currentToken !== scan.token) return { valid: false, message: 'Invalid QR code token' };
  return { valid: true, session, message: 'QR code is valid' };
};

// Stop QR session
export const stopQRSession = async (sessionId) => {
  try {
    // Both terminal updates commit or roll back together. Requires a replica set.
    // https://mongoosejs.com/docs/8.x/docs/transactions.html
    return await QRSession.db.transaction(async transaction => {
      const session = await QRSession.findOneAndUpdate(
        { sessionId },
        { isActive: false, endTime: new Date() },
        { new: true, session: transaction }
      );
      if (!session) return null;
      const lecture = await Lecture.findByIdAndUpdate(session.lectureId, {
        qrSessionActive: false,
        status: 'completed'
      }, { session: transaction });
      if (!lecture) throw new Error('Lecture not found');
      return session;
    });
  } catch (error) {
    console.error('Stop QR session error:', error);
    throw error;
  }
};
