import QRCode from 'qrcode';
import { randomUUID } from 'node:crypto';
import { QRSession } from '../models/index.js';
import { deriveQR, verifyQR } from './qrProtocol.js';
import { stopSession } from './sessionLifecycle.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objectId = /^[0-9a-f]{24}$/i;
const legacyLive = (session, now) => now < Math.min(session.endTime.getTime(), session.startTime.getTime() + 60000);
const sessionEnded = message => Object.assign(new Error(message), { code: 'QR_SESSION_ENDED' });

export function parseQRData(qrData) {
  if (typeof qrData !== 'string' || qrData.length > 4096) return null;
  let scan;
  try { scan = JSON.parse(qrData); } catch { return null; }
  if (!scan || Array.isArray(scan) || typeof scan !== 'object' ||
      typeof scan.sessionId !== 'string' || !uuid.test(scan.sessionId) ||
      typeof scan.lectureId !== 'string' || !objectId.test(scan.lectureId) ||
      typeof scan.token !== 'string' || !Number.isSafeInteger(scan.timestamp) || scan.timestamp < 0) return null;
  if (scan.protocol === 'hmac-v1') {
    if (typeof scan.teacherId !== 'string' || !objectId.test(scan.teacherId) ||
        typeof scan.keyId !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(scan.keyId) ||
        !Number.isSafeInteger(scan.slot) || scan.slot < 0 || !/^[0-9a-f]{64}$/.test(scan.token)) return null;
  } else if ((scan.protocol && scan.protocol !== 'legacy-uuid-v1') || !uuid.test(scan.token)) return null;
  return scan;
}

export async function displaySession(session, now = Date.now()) {
  const bound = { ...(session.toObject ? session.toObject() : session),
    lectureId: session.lectureId._id || session.lectureId };
  const payload = session.protocol === 'hmac-v1' ? deriveQR(bound, now) : JSON.parse(session.qrData);
  const qrData = JSON.stringify(payload);
  const qrCodeDataURL = await QRCode.toDataURL(qrData, { errorCorrectionLevel: 'M', margin: 1, width: 256 });
  return { sessionId: session.sessionId, endTime: session.endTime, isActive: session.isActive,
    qrData, qrCodeDataURL, token: payload.token,
    timestamp: payload.timestamp, tokenGeneratedAt: new Date(payload.timestamp),
    tokenAge: now - payload.timestamp, nextRotationAt: payload.nextRotationAt || payload.timestamp + 6000,
    refreshAfterMs: Math.max(0, (payload.nextRotationAt || payload.timestamp + 6000) - now), needsRefresh: false };
}

export async function generateNewToken(sessionId) {
  const session = await QRSession.findOne({ sessionId, isActive: true });
  const now = Date.now();
  if (!session) throw sessionEnded('Session is not active');
  if (now >= session.endTime.getTime() || (session.protocol !== 'hmac-v1' && !legacyLive(session, now))) {
    await stopSession(sessionId, 'expired');
    throw sessionEnded('Session has expired');
  }
  if (session.protocol === 'hmac-v1') return displaySession(session, now);
  // Bounded compatibility only: no new session uses legacy UUID rotation.
  const payload = { ...JSON.parse(session.qrData), token: randomUUID(), timestamp: now };
  const updated = await QRSession.findOneAndUpdate({ _id: session._id, isActive: true }, {
    currentToken: payload.token, tokenGeneratedAt: new Date(now), qrData: JSON.stringify(payload),
  }, { new: true });
  if (!updated) throw sessionEnded('Session is not active');
  return displaySession(updated, now);
}

export async function validateQRScan(qrData) {
  const scan = parseQRData(qrData);
  if (!scan) return { valid: false, message: 'Invalid QR code format' };
  const session = await QRSession.findOne({ sessionId: scan.sessionId, isActive: true });
  const now = Date.now();
  if (!session || session.lectureId.toString() !== scan.lectureId.toLowerCase()) return { valid: false, message: 'Invalid or expired QR code' };
  let valid;
  if (session.protocol === 'hmac-v1') valid = verifyQR(scan, session, now);
  else valid = !scan.protocol || scan.protocol === 'legacy-uuid-v1';
  if (session.protocol !== 'hmac-v1') valid = valid && legacyLive(session, now) &&
    now >= session.startTime.getTime() && now - session.tokenGeneratedAt.getTime() <= 6000 && session.currentToken === scan.token;
  return valid ? { valid: true, session, acceptedAt: new Date(now), scan } :
    { valid: false, message: 'QR code is invalid or expired; scan the latest code' };
}

export const stopQRSession = stopSession;
