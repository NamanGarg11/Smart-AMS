import bcrypt from 'bcryptjs';
import { User } from '../models/index.js';
import AuthSession from '../models/AuthSession.js';
import { credentialTag, issueSession } from '../utils/browserSessions.js';
import { reportOptions } from '../utils/reportQueries.js';
import { runTransaction } from '../utils/transactions.js';
import { requireRegistrationAllowed, findTeacherInvitation, consumeTeacherInvitation, teacherInvitationDenied } from './teacherInvitationService.js';

const DUMMY_HASH = '$2b$12$SSXSIb.TaghuB5R/JivisuDeNEBSAHab8WAREiN5v4dUsD4a57V2u';
const fail = (status, message) => Object.assign(new Error(message), { status });

export async function registerAccount({ body, previousSession, teacherInvitesEnabled = false }) {
  requireRegistrationAllowed(body, teacherInvitesEnabled);
  const { name, email, employeeId, password, department, class: userClass, section } = body;
  try {
    return await runTransaction(User.db, async transaction => {
      const invitation = body.role === 'teacher' ? await findTeacherInvitation({ body, transaction }) : null;
      const claims = invitation
        ? { email: invitation.email, employeeId: invitation.employeeId, department: invitation.department, role: 'teacher' }
        : { email, employeeId, role: 'student', department, class: userClass, section };
      const [user] = await User.create([{ name, password, ...claims }], { session: transaction });
      // Hashing runs in User's save hook before the first transactional write;
      // do not hold the invitation write lock during bcrypt's expensive work.
      if (invitation) await consumeTeacherInvitation({ invitationId: invitation._id, userId: user._id, transaction });
      const issued = await issueSession(user, previousSession, transaction);
      return { user: user.toObject(), issued: { ...issued, record: issued.record.toObject() } };
    });
  } catch (error) {
    if (body.role === 'teacher' && error.code === 11000) throw teacherInvitationDenied();
    throw error;
  }
}

export async function loginAccount({ body: { email, password }, previousSession }) {
  const checked = await User.findOne({ email });
  const valid = await bcrypt.compare(password, checked?.password || DUMMY_HASH);
  if (!checked || !checked.isActive || !valid) throw fail(401, 'Invalid email or password');
  return runTransaction(User.db, async transaction => {
    const user = await User.findById(checked._id).session(transaction);
    if (!user?.isActive || credentialTag(user) !== credentialTag(checked)) throw fail(401, 'Invalid email or password');
    // Serialize login with logout-all; sessions pin the current durable epoch.
    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } }, { session: transaction });
    const issued = await issueSession(user, previousSession, transaction);
    return { user: user.toObject(), issued: { ...issued, record: issued.record.toObject() } };
  });
}

export async function logoutAccount({ userId, sessionId }) {
  await AuthSession.updateOne({ _id: sessionId, userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function logoutAllAccounts({ userId }) {
  await runTransaction(User.db, async transaction => {
    await User.updateOne({ _id: userId }, { $inc: { sessionVersion: 1 } }, { session: transaction });
    await AuthSession.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session: transaction });
  });
}

export async function listAccountSessions({ user, currentSessionId, query }) {
  const { page, limit } = reportOptions(query);
  const now = new Date();
  const filter = { userId: user._id, sessionVersion: user.sessionVersion || 0, revokedAt: null,
    credentialTag: credentialTag(user), idleExpiresAt: { $gt: now }, absoluteExpiresAt: { $gt: now } };
  const [rows, total] = await Promise.all([
    AuthSession.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AuthSession.countDocuments(filter),
  ]);
  return { sessions: rows.map(row => ({ id: row.publicId, current: row._id === currentSessionId,
    createdAt: row.createdAt, lastSeenAt: row.lastSeenAt, idleExpiresAt: row.idleExpiresAt, absoluteExpiresAt: row.absoluteExpiresAt })),
  pagination: { current: page, pages: Math.ceil(total / limit), total } };
}

export async function revokeAccountSession({ userId, sessionId, currentSessionId }) {
  const row = await AuthSession.findOneAndUpdate({ publicId: sessionId, userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }, { new: true });
  if (!row) throw fail(404, 'Session not found');
  return row._id === currentSessionId;
}
