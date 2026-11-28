import { createHmac, timingSafeEqual } from 'node:crypto';

export const SLOT_MS = 6000;
export function readQRKeys(env = process.env) {
  const invalid = () => Object.assign(new Error('QR signing key configuration is invalid or missing'), { code: 'QR_CONFIG' });
  let entries;
  try { entries = JSON.parse(env.QR_SIGNING_KEYS); } catch { throw invalid(); }
  if (!entries || Array.isArray(entries) || typeof entries !== 'object' ||
      !/^[A-Za-z0-9_-]{1,32}$/.test(env.QR_ACTIVE_KEY_ID || '') ||
      !Object.hasOwn(entries, env.QR_ACTIVE_KEY_ID) || Object.keys(entries).length > 10 ||
      Object.entries(entries).some(([id, key]) => !/^[A-Za-z0-9_-]{1,32}$/.test(id) ||
        typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key))) throw invalid();
  return { activeId: env.QR_ACTIVE_KEY_ID,
    keys: new Map(Object.entries(entries).map(([id, key]) => [id, Buffer.from(key, 'hex')])) };
}

function signature(session, slot, key) {
  return createHmac('sha256', key).update(JSON.stringify([
    'smart-attendance/qr', 'hmac-v1', session.sessionId, session.lectureId.toString(), session.keyId, slot,
  ])).digest('hex');
}

export function deriveQR(session, now = Date.now(), ring = readQRKeys()) {
  const key = ring.keys.get(session.keyId);
  if (!key) throw new Error('QR signing key is unavailable');
  const slot = Math.floor(now / SLOT_MS);
  return { protocol: 'hmac-v1', sessionId: session.sessionId, lectureId: session.lectureId.toString(),
    teacherId: session.teacherId.toString(), keyId: session.keyId, slot,
    token: signature(session, slot, key), timestamp: slot * SLOT_MS, nextRotationAt: (slot + 1) * SLOT_MS };
}

export function verifyQR(scan, session, now = Date.now(), ring = readQRKeys()) {
  const key = ring.keys.get(session.keyId);
  const slot = Math.floor(now / SLOT_MS);
  if (!key || !session.isActive || now < session.startTime.getTime() || now >= session.endTime.getTime() ||
      scan.protocol !== 'hmac-v1' || scan.keyId !== session.keyId || scan.sessionId !== session.sessionId ||
      scan.lectureId !== session.lectureId.toString() || scan.teacherId !== session.teacherId.toString() ||
      !Number.isSafeInteger(scan.slot) || ![slot, slot - 1].includes(scan.slot) ||
      scan.timestamp !== scan.slot * SLOT_MS || typeof scan.token !== 'string' || !/^[0-9a-f]{64}$/.test(scan.token)) return false;
  return timingSafeEqual(Buffer.from(scan.token, 'hex'), Buffer.from(signature(session, scan.slot, key), 'hex'));
}
