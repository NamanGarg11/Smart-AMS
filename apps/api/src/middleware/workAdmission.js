const admission = Symbol('requestWorkAdmission');
const unavailable = res => res.set({ 'Cache-Control': 'no-store', 'Retry-After': '1' })
  .status(503).json({ success: false, message: 'Service temporarily unavailable' });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const stop = /^\/api\/qr\/stop\/([^/]+)\/?$/i;
const revoke = /^\/api\/auth\/sessions\/([^/]+)\/?$/i;
function sessionPath(pattern, path) {
  const match = pattern.exec(path);
  // Express decodes route parameters, not static segments. Mirror that boundary.
  try { return Boolean(match && uuid.test(decodeURIComponent(match[1]))); }
  catch { return false; }
}
function poolFor(req) {
  const path = req.originalUrl.split('?')[0];
  if ((req.method === 'POST' && (/^\/api\/auth\/(logout|logout-all)\/?$/i.test(path) || sessionPath(stop, path))) ||
      (req.method === 'DELETE' && sessionPath(revoke, path))) return 'reserved';
  if (req.method === 'POST' && /^\/api\/auth\/(login|register)\/?$/i.test(path)) return 'auth';
  return 'normal';
}
function capacity(env, name, fallback, maximum) {
  const raw = env[name];
  const value = raw === undefined ? fallback : Number(raw);
  if ((raw !== undefined && (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw))) ||
      !Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new Error(`${name} must be an integer between 1 and ${maximum}`);
  }
  return value;
}

// One instance per app/process. Pools bound concurrent work, independently of
// MongoDB's durable per-minute account/IP quotas; there is deliberately no queue.
export function createWorkAdmission(env = process.env) {
  const limits = {
    normal: capacity(env, 'API_WORK_MAX_IN_FLIGHT', 64, 1024),
    reserved: capacity(env, 'API_WORK_RESERVED_MAX_IN_FLIGHT', 16, 128),
    auth: capacity(env, 'API_AUTH_MAX_IN_FLIGHT', 4, 64),
  };
  const inFlight = { normal: 0, reserved: 0, auth: 0 };
  return (req, res, next) => {
    const pool = poolFor(req);
    if (inFlight[pool] >= limits[pool]) return unavailable(res);
    inFlight[pool]++;
    const state = { active: 0, closed: false, released: false, release() {
      if (!state.closed || state.active !== 0 || state.released) return;
      state.released = true;
      inFlight[pool]--;
    } };
    req[admission] = state;
    const close = () => { state.closed = true; state.release(); };
    res.once('finish', close);
    res.once('close', close);
    next();
  };
}

// Every async CSRF/auth middleware and controller must use this wrapper. next()
// can start a downstream promise before the caller settles, so each invocation
// holds its own reference. Timeout/disconnect closes the response only: capacity
// remains held until ALL tracked promises settle. Untracked parsers/validators
// may yield; a subsequent wrapped handler is denied once the response is closed.
// Do not detach database/hash work from a wrapped handler's returned promise.
export function trackWork(handler) {
  return function trackedRequestWork(req, res, next) {
    const state = req[admission];
    if (!state) return handler(req, res, next); // Direct service/controller tests.
    if (state.closed || res.writableEnded || res.destroyed || req.aborted) return;
    state.active++;
    let result;
    try { result = handler(req, res, next); }
    catch (error) { state.active--; state.release(); return next(error); }
    return Promise.resolve(result).catch(next).finally(() => { state.active--; state.release(); });
  };
}
