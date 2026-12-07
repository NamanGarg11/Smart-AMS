import { logFailure } from '../utils/errors.js';
import { csrfFor, readSession, issueSession, sessionCookie, clearSessionCookie, limitAuthAttempt } from '../utils/browserSessions.js';
import { admitRequest } from '../utils/requestQuota.js';
import { sendTransactionFailure } from '../utils/transactions.js';
import { registerAccount, loginAccount, logoutAccount, logoutAllAccounts, listAccountSessions, revokeAccountSession } from '../services/authService.js';
import { requireRegistrationAllowed, teacherInvitationDenied } from '../services/teacherInvitationService.js';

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
    const teacherInvitesEnabled = req.app.locals.features.teacherInvites;
    requireRegistrationAllowed(req.body, teacherInvitesEnabled);
    try { await limitAuthAttempt(req, 'register', req.body.email); }
    catch (error) {
      if (req.body.role === 'teacher' && error.status === 429) throw teacherInvitationDenied();
      throw error;
    }
    const result = await registerAccount({ body: req.body, previousSession: req.browserSession, teacherInvitesEnabled });
    signedIn(req, res, result.user, result.issued, 201);
  } catch (error) { errorResponse(req, res, error); }
}

export async function loginUser(req, res) {
  try {
    await limitAuthAttempt(req, 'login', req.body.email);
    const result = await loginAccount({ body: req.body, previousSession: req.browserSession });
    signedIn(req, res, result.user, result.issued);
  } catch (error) { errorResponse(req, res, error); }
}

export function getUserProfile(req, res) {
  res.json({ success: true, data: { user: userDTO(req.user), csrfToken: csrfFor(req.browserSession.token) } });
}

export async function logoutUser(req, res) {
  try {
    await logoutAccount({ userId: req.user._id, sessionId: req.authSession._id });
    clearSessionCookie(req, res);
    res.json({ success: true, message: 'Signed out', data: { csrfToken: null } });
  } catch (error) { errorResponse(req, res, error); }
}

export async function logoutAll(req, res) {
  try {
    await logoutAllAccounts({ userId: req.user._id });
    clearSessionCookie(req, res);
    res.json({ success: true, message: 'All sessions signed out', data: { csrfToken: null } });
  } catch (error) { errorResponse(req, res, error); }
}

export async function listSessions(req, res) {
  try {
    const data = await listAccountSessions({ user: req.user.toObject(), currentSessionId: req.authSession._id, query: req.query });
    res.json({ success: true, data });
  } catch (error) { errorResponse(req, res, error); }
}

export async function revokeSession(req, res) {
  try {
    const currentSessionRevoked = await revokeAccountSession({ userId: req.user._id, sessionId: req.params.sessionId, currentSessionId: req.authSession._id });
    if (currentSessionRevoked) clearSessionCookie(req, res);
    res.json({ success: true, data: { currentSessionRevoked, ...(currentSessionRevoked ? { csrfToken: null } : {}) } });
  } catch (error) { errorResponse(req, res, error); }
}
