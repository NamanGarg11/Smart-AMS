import { logFailure } from '../utils/errors.js';
import bcrypt from 'bcryptjs';
import { User } from '../models/index.js';
import AuthSession from '../models/AuthSession.js';
import { credentialTag, csrfFor, readSession, issueSession, sessionCookie, clearSessionCookie, limitAuthAttempt } from '../utils/browserSessions.js';
import { admitRequest } from '../utils/requestQuota.js';
import { reportOptions } from '../utils/reportQueries.js';
import { runTransaction, sendTransactionFailure } from '../utils/transactions.js';

const DUMMY_HASH = '$2b$12$SSXSIb.TaghuB5R/JivisuDeNEBSAHab8WAREiN5v4dUsD4a57V2u';
const fail = (status, message) => Object.assign(new Error(message), { status });
const userDTO = user => ({ id: user._id, name: user.name, email: user.email, employeeId: user.employeeId,
  role: user.role, department: user.department, ...(user.role === 'student' ? { class: user.class, section: user.section } : {}),
  profileImage: user.profileImage, createdAt: user.createdAt });
function errorResponse(req, res, error) {
  if (sendTransactionFailure(res, error)) return;
  if (!error.status) logFailure(req, 'Authentication service failed', error);
  if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
  const duplicate = error.code === 11000;
  res.status(error.status || (duplicate ? 400 : 503)).json({ success: false,
    message: error.status ? error.message : duplicate ? 'Account already exists' : 'Authentication service temporarily unavailable' });
}
function signedIn(req, res, user, issued, status = 200) {
  sessionCookie(req, res, issued.token, issued.record);
  res.status(status).json({ success: true, message: status === 201 ? 'Registration successful' : 'Signed in successfully',
    data: { user: userDTO(user), csrfToken: issued.csrfToken } });
}

export async function getCsrf(req, res) {
  try {
    if ((req.get('Origin') && !req.app.locals.auth.allowedOrigins.includes(req.get('Origin'))) || req.get('Sec-Fetch-Site') === 'cross-site') {
      throw fail(403, 'Request origin is not trusted');
    }
    let context = await readSession(req);
    if (context) {
      if (!await admitRequest(req, res, ['csrf-context-v1', context.record.publicId], 60)) return;
    } else {
      // Only new anonymous allocations share an IP quota. req.ip inherits the
      // explicit TRUST_PROXY policy; authenticated API admission stays per account.
      if (!await admitRequest(req, res, ['csrf-allocation-v1', req.ip], 2000)) return;
      const issued = await issueSession();
      sessionCookie(req, res, issued.token, issued.record);
      context = issued;
    }
    res.json({ success: true, data: { csrfToken: csrfFor(context.token) } });
  } catch (error) { errorResponse(req, res, error); }
}

export async function registerUser(req, res) {
  try {
    if (req.body.role !== 'student') throw fail(403, 'Teacher accounts are institution-managed. Contact your institution');
    const { name, email, employeeId, password, department, class: userClass, section } = req.body;
    await limitAuthAttempt(req, 'register', email);
    const result = await runTransaction(User.db, async transaction => {
      const [user] = await User.create([{ name, email, employeeId, password, role: 'student', department, class: userClass, section }], { session: transaction });
      const issued = await issueSession(user, req.browserSession, transaction);
      return { user, issued };
    });
    signedIn(req, res, result.user, result.issued, 201);
  } catch (error) { errorResponse(req, res, error); }
}

export async function loginUser(req, res) {
  try {
    const { email, password } = req.body;
    await limitAuthAttempt(req, 'login', email);
    const checked = await User.findOne({ email });
    const valid = await bcrypt.compare(password, checked?.password || DUMMY_HASH);
    if (!checked || !checked.isActive || !valid) throw fail(401, 'Invalid email or password');
    const result = await runTransaction(User.db, async transaction => {
      const user = await User.findById(checked._id).session(transaction);
      if (!user?.isActive || credentialTag(user) !== credentialTag(checked)) throw fail(401, 'Invalid email or password');
      // Serialize login with logout-all; sessions pin the current durable epoch.
      await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } }, { session: transaction });
      const issued = await issueSession(user, req.browserSession, transaction);
      return { user, issued };
    });
    signedIn(req, res, result.user, result.issued);
  } catch (error) { errorResponse(req, res, error); }
}

export function getUserProfile(req, res) {
  res.json({ success: true, data: { user: userDTO(req.user), csrfToken: csrfFor(req.browserSession.token) } });
}

export async function logoutUser(req, res) {
  try {
    await AuthSession.updateOne({ _id: req.authSession._id, userId: req.user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
    clearSessionCookie(req, res);
    res.json({ success: true, message: 'Signed out', data: { csrfToken: null } });
  } catch (error) { errorResponse(req, res, error); }
}

export async function logoutAll(req, res) {
  try {
    await runTransaction(User.db, async transaction => {
      await User.updateOne({ _id: req.user._id }, { $inc: { sessionVersion: 1 } }, { session: transaction });
      await AuthSession.updateMany({ userId: req.user._id, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session: transaction });
    });
    clearSessionCookie(req, res);
    res.json({ success: true, message: 'All sessions signed out', data: { csrfToken: null } });
  } catch (error) { errorResponse(req, res, error); }
}

export async function listSessions(req, res) {
  try {
    const { page, limit } = reportOptions(req.query);
    const now = new Date();
    const filter = { userId: req.user._id, sessionVersion: req.user.sessionVersion || 0, revokedAt: null,
      credentialTag: credentialTag(req.user), idleExpiresAt: { $gt: now }, absoluteExpiresAt: { $gt: now } };
    const [rows, total] = await Promise.all([
      AuthSession.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      AuthSession.countDocuments(filter),
    ]);
    res.json({ success: true, data: { sessions: rows.map(row => ({ id: row.publicId, current: row._id === req.authSession._id,
      createdAt: row.createdAt, lastSeenAt: row.lastSeenAt, idleExpiresAt: row.idleExpiresAt, absoluteExpiresAt: row.absoluteExpiresAt })),
      pagination: { current: page, pages: Math.ceil(total / limit), total } } });
  } catch (error) { errorResponse(req, res, error); }
}

export async function revokeSession(req, res) {
  try {
    const row = await AuthSession.findOneAndUpdate({ publicId: req.params.sessionId, userId: req.user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }, { new: true });
    if (!row) throw fail(404, 'Session not found');
    const currentSessionRevoked = row._id === req.authSession._id;
    if (currentSessionRevoked) clearSessionCookie(req, res);
    res.json({ success: true, data: { currentSessionRevoked, ...(currentSessionRevoked ? { csrfToken: null } : {}) } });
  } catch (error) { errorResponse(req, res, error); }
}
