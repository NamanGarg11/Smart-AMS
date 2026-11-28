import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import AuthSession from '../models/AuthSession.js';
import AuthAttempt from '../models/AuthAttempt.js';

const DAY = 86400000;
const IDLE_MS = 7 * DAY;
const ABSOLUTE_MS = 30 * DAY;
export const sessionHash = value => createHash('sha256').update(value).digest('hex');
export const credentialTag = user => sessionHash(JSON.stringify([user.role, user.password]));
export const csrfFor = token => createHmac('sha256', token).update('smart-attendance/csrf/v1').digest('base64url');

export function configureSessions(env, origins) {
  const production = env.NODE_ENV === 'production';
  let allowedOrigins = origins;
  if (env.APP_ORIGIN) {
    let parsed;
    try { parsed = new URL(env.APP_ORIGIN); } catch { /* rejected below */ }
    if (!parsed || parsed.origin !== env.APP_ORIGIN || !['http:', 'https:'].includes(parsed.protocol) ||
      (production && parsed.protocol !== 'https:')) throw new Error('APP_ORIGIN must be an exact trusted origin (HTTPS in production)');
    allowedOrigins = [parsed.origin];
  } else if (production) throw new Error('APP_ORIGIN is required in production');
  return { production, allowedOrigins, cookieName: production ? '__Host-session' : 'attendance_session' };
}

function cookieToken(req) {
  const header = req.headers.cookie || '';
  if (typeof header !== 'string' || header.length > 4096) return null;
  const name = req.app.locals.auth.cookieName;
  const matches = header.split(';').map(value => value.trim()).filter(value => value.startsWith(name + '='));
  if (matches.length !== 1) return null;
  const token = matches[0].slice(name.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

export async function readSession(req) {
  if (req.sessionLoaded) return req.browserSession;
  const token = cookieToken(req);
  const now = new Date();
  const record = token ? await AuthSession.findOne({ _id: sessionHash(token), revokedAt: null,
    idleExpiresAt: { $gt: now }, absoluteExpiresAt: { $gt: now } }).lean() : null;
  req.sessionLoaded = true;
  req.browserSession = record ? { token, record } : null;
  return req.browserSession;
}

export function sessionCookie(req, res, token, record) {
  res.cookie(req.app.locals.auth.cookieName, token, { httpOnly: true,
    secure: req.app.locals.auth.production, sameSite: 'lax', path: '/',
    maxAge: Math.max(0, Math.min(record.idleExpiresAt.getTime(), record.absoluteExpiresAt.getTime()) - Date.now()) });
}
export function clearSessionCookie(req, res) {
  res.clearCookie(req.app.locals.auth.cookieName, { httpOnly: true, secure: req.app.locals.auth.production, sameSite: 'lax', path: '/' });
}

export async function issueSession(user = null, previous = null, transaction) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const [record] = await AuthSession.create([{ _id: sessionHash(token), publicId: randomUUID(), userId: user?._id || null,
    sessionVersion: user?.sessionVersion || 0, credentialTag: user ? credentialTag(user) : undefined,
    createdAt: now, lastSeenAt: now, idleExpiresAt: new Date(now.getTime() + (user ? IDLE_MS : 900000)),
    absoluteExpiresAt: new Date(now.getTime() + (user ? ABSOLUTE_MS : 900000)) }], { session: transaction });
  if (previous) await AuthSession.updateOne({ _id: previous.record._id, revokedAt: null }, { $set: { revokedAt: now } }, { session: transaction });
  return { token, record, csrfToken: csrfFor(token) };
}

export async function touchSession(req, res, context) {
  const now = new Date();
  if (context.record.lastSeenAt.getTime() > now.getTime() - 300000) return;
  const updated = await AuthSession.findOneAndUpdate({ _id: context.record._id, revokedAt: null,
    lastSeenAt: context.record.lastSeenAt, idleExpiresAt: { $gt: now }, absoluteExpiresAt: { $gt: now } }, {
    $set: { lastSeenAt: now, idleExpiresAt: new Date(Math.min(now.getTime() + IDLE_MS, context.record.absoluteExpiresAt.getTime())) },
  }, { new: true });
  if (updated) sessionCookie(req, res, context.token, updated);
}

export async function protectCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  res.set('Cache-Control', 'no-store');
  if (!req.app.locals.auth.allowedOrigins.includes(req.get('Origin')) || req.get('Sec-Fetch-Site') === 'cross-site') {
    return res.status(403).json({ success: false, code: 'CSRF_INVALID', message: 'Request origin is not trusted' });
  }
  try {
    const context = await readSession(req);
    const supplied = req.get('X-CSRF-Token');
    if (!context || typeof supplied !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(supplied) ||
        !timingSafeEqual(Buffer.from(supplied), Buffer.from(csrfFor(context.token)))) {
      return res.status(403).json({ success: false, code: 'CSRF_INVALID', message: 'Session verification changed. Reload and review before retrying' });
    }
    next();
  } catch {
    res.status(503).json({ success: false, message: 'Session service temporarily unavailable' });
  }
}

export async function limitAuthAttempt(req, kind, email) {
  const windowMs = 900000;
  const bucket = Math.floor(Date.now() / windowMs);
  const id = sessionHash(JSON.stringify([kind, email, req.ip, bucket]));
  const expiresAt = new Date((bucket + 1) * windowMs);
  let row;
  try {
    row = await AuthAttempt.findOneAndUpdate({ _id: id }, { $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true, new: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
    row = await AuthAttempt.findOneAndUpdate({ _id: id }, { $inc: { count: 1 } }, { new: true });
  }
  if (row.count > 10) throw Object.assign(new Error('Too many sign-in attempts. Try again later'), {
    status: 429, retryAfter: Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000)) });
}
