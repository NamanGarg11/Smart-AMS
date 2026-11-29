import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { once } from 'node:events';
import { before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { User } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';
import AuthAttempt from '../src/models/AuthAttempt.js';
import connectDB from '../src/config/database.js';

const origin = 'http://127.0.0.1:3000';
const cookieFrom = response => response.headers.getSetCookie().find(value => value.startsWith('attendance_session='))?.split(';')[0];
const raw = cookie => cookie.split('=')[1];
const hash = value => createHash('sha256').update(value).digest('hex');

describe('revocable browser sessions and CSRF', { concurrency: false }, () => {
  const f = fixtures();
  const sessions = () => mongoose.connection.collection('authsessions');
  const counters = () => mongoose.connection.collection('authattempts');
  before(async () => { await User.createIndexes(); });
  beforeEach(async () => { await sessions().deleteMany({}); await counters().deleteMany({}); });

  async function request(path, { cookie, csrf, method = 'GET', body, headers = {}, url = f.url } = {}) {
    const response = await fetch(url + path, { method, headers: { Origin: origin,
      'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}),
      ...(csrf ? { 'X-CSRF-Token': csrf } : {}), ...headers },
      ...(body === undefined || ['GET', 'HEAD'].includes(method) ? {} : { body: JSON.stringify(body) }) });
    return { response, status: response.status, body: await response.json() };
  }
  async function bootstrap(options = {}) {
    const result = await request('/api/auth/csrf', options);
    assert.equal(result.status, 200, 'CSRF bootstrap is available');
    const cookie = cookieFrom(result.response) || options.cookie;
    assert.ok(cookie);
    return { ...result, cookie, csrf: result.body.data.csrfToken };
  }
  async function login(user = f.student) {
    const anonymous = await bootstrap();
    const result = await request('/api/auth/login', { ...anonymous, method: 'POST',
      body: { email: user.email, password: 'synthetic-password' } });
    assert.equal(result.status, 200);
    return { ...result, anonymous, cookie: cookieFrom(result.response), csrf: result.body.data.csrfToken };
  }

  test('bootstrap creates an HttpOnly cookie, stores only its hash and rejects fixed attacker cookies', async () => {
    const result = await bootstrap({ cookie: 'attendance_session=' + 'A'.repeat(43) });
    assert.notEqual(raw(result.cookie), 'A'.repeat(43));
    assert.match(result.response.headers.get('set-cookie'), /HttpOnly/i);
    assert.match(result.response.headers.get('set-cookie'), /SameSite=Lax/i);
    assert.match(result.response.headers.get('set-cookie'), /Path=\//i);
    assert.equal(result.response.headers.get('cache-control'), 'no-store');
    const row = await sessions().findOne({ _id: hash(raw(result.cookie)) });
    assert.ok(row);
    assert.equal(row.userId, null);
    assert.equal(JSON.stringify(row).includes(raw(result.cookie)), false);
    assert.equal(JSON.stringify(row).includes(result.csrf), false);
    assert.equal((await request('/api/auth/profile', result)).status, 401);
  });

  test('production uses a host-only Secure __Host-session cookie', async () => {
    const app = createApp({ NODE_ENV: 'production', CORS_ORIGINS: 'https://attendance.example.com', APP_ORIGIN: 'https://attendance.example.com' });
    const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/csrf`);
      assert.equal(response.status, 200);
      const value = response.headers.get('set-cookie');
      assert.match(value, /^__Host-session=/);
      assert.match(value, /; Secure/i); assert.match(value, /; HttpOnly/i);
      assert.doesNotMatch(value, /Domain=/i);
    } finally { await new Promise(resolve => server.close(resolve)); }
  });

  test('login rotates the anonymous session and returns a profile without bearer credentials', async () => {
    const signedIn = await login();
    assert.notEqual(signedIn.cookie, signedIn.anonymous.cookie);
    assert.equal(signedIn.body.data.user.id, f.student.id);
    assert.equal('token' in signedIn.body.data, false);
    assert.equal((await request('/api/auth/profile', signedIn)).status, 200);
    assert.equal((await request('/api/auth/profile', signedIn.anonymous)).status, 401);
    const row = await sessions().findOne({ _id: hash(raw(signedIn.cookie)) });
    assert.equal(row.userId.toString(), f.student.id);
    assert.equal(JSON.stringify(row).includes(raw(signedIn.cookie)), false);
    const profile = await request('/api/auth/profile', signedIn);
    assert.equal(JSON.stringify(profile.body).includes(f.student.password), false);
  });

  test('legacy signed JWTs and credentials outside the selected cookie are rejected', async () => {
    const payload = Buffer.from(JSON.stringify({ userId: f.student.id, role: 'student' })).toString('base64url');
    const head = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
    const unsigned = `${head}.${payload}`;
    const token = unsigned + '.' + createHmac('sha256', process.env.JWT_SECRET || 'legacy-secret').update(unsigned).digest('base64url');
    assert.equal((await request('/api/auth/profile', { headers: { Authorization: `Bearer ${token}` } })).status, 401);
    const valid = await login();
    assert.equal((await request('/api/auth/profile?token=' + raw(valid.cookie))).status, 401);
    assert.equal((await request('/api/auth/profile', { cookie: `${valid.cookie}; ${valid.cookie}` })).status, 401);
  });

  test('all unsafe API requests require trusted Origin and the session-bound CSRF token', async () => {
    const user = await login();
    const other = await bootstrap();
    for (const options of [{ csrf: undefined }, { csrf: other.csrf }, { headers: { Origin: 'null' } },
      { headers: { Origin: '' } }, { headers: { 'Sec-Fetch-Site': 'cross-site' } }]) {
      assert.equal((await request('/api/auth/logout', { ...user, method: 'POST', ...options })).status, 403);
    }
    for (const path of ['/api/auth/login', '/api/auth/register', '/api/attendance/mark', '/api/future-route']) {
      assert.equal((await request(path, { cookie: user.cookie, method: 'POST', body: {} })).status, 403);
    }
    assert.equal((await request('/api/auth/profile', user)).status, 200);
  });

  test('CSRF bootstrap is stable across tabs and does not rotate a signed-in session', async () => {
    const user = await login();
    const results = await Promise.all([bootstrap(user), bootstrap(user)]);
    assert.ok(results.every(result => result.csrf === user.csrf && result.cookie === user.cookie));
    assert.equal(await sessions().countDocuments({ userId: f.student._id, revokedAt: null }), 1);
  });

  test('logout revokes server-side and is visible to another API replica', async () => {
    const user = await login();
    assert.equal((await request('/api/auth/logout', { ...user, method: 'POST' })).status, 200);
    const server = createApp({}).listen(0, '127.0.0.1'); await once(server, 'listening');
    try { assert.equal((await request('/api/auth/profile', { ...user, url: `http://127.0.0.1:${server.address().port}` })).status, 401); }
    finally { await new Promise(resolve => server.close(resolve)); }
    assert.ok((await sessions().findOne({ _id: hash(raw(user.cookie)) })).revokedAt instanceof Date);
  });

  test('logout-all invalidates every old session while a later login works', async () => {
    const first = await login(), second = await login();
    assert.equal((await request('/api/auth/logout-all', { ...first, method: 'POST' })).status, 200);
    for (const client of [first, second]) assert.equal((await request('/api/auth/profile', client)).status, 401);
    assert.equal((await request('/api/auth/profile', await login())).status, 200);
  });

  test('session listing/revocation is self-scoped and never returns raw secrets or token hashes', async () => {
    const first = await login(), second = await login(), foreign = await login(f.otherStudent);
    const listed = await request('/api/auth/sessions?limit=1', first);
    assert.equal(listed.status, 200); assert.equal(listed.body.data.pagination.total, 2);
    assert.equal(listed.body.data.sessions.length, 1);
    for (const secret of [raw(first.cookie), raw(second.cookie), hash(raw(first.cookie)), first.csrf]) {
      assert.equal(JSON.stringify(listed.body).includes(secret), false);
    }
    const secondRow = await sessions().findOne({ _id: hash(raw(second.cookie)) });
    assert.equal((await request(`/api/auth/sessions/${secondRow.publicId}`, { ...foreign, method: 'DELETE' })).status, 404);
    assert.equal((await request(`/api/auth/sessions/${secondRow.publicId}`, { ...first, method: 'DELETE' })).status, 200);
    assert.equal((await request('/api/auth/profile', second)).status, 401);
    assert.equal((await request('/api/auth/profile', first)).status, 200);
  });

  test('idle and absolute expiry are enforced before TTL cleanup', async () => {
    for (const field of ['idleExpiresAt', 'absoluteExpiresAt']) {
      const user = await login();
      const id = hash(raw(user.cookie));
      await sessions().updateOne({ _id: id }, { $set: { [field]: new Date(0) } });
      assert.equal((await request('/api/auth/profile', user)).status, 401);
      assert.ok(await sessions().findOne({ _id: id }));
    }
  });

  test('coarsened activity renewal never extends the absolute lifetime', async () => {
    const user = await login();
    const absolute = new Date(Date.now() + 86400000);
    await sessions().updateOne({ _id: hash(raw(user.cookie)) }, { $set: {
      lastSeenAt: new Date(Date.now() - 600000), idleExpiresAt: new Date(Date.now() + 600000), absoluteExpiresAt: absolute } });
    assert.equal((await request('/api/auth/profile', user)).status, 200);
    const row = await sessions().findOne({ _id: hash(raw(user.cookie)) });
    assert.equal(row.idleExpiresAt.getTime(), absolute.getTime());
    assert.ok(row.lastSeenAt.getTime() > Date.now() - 60000);
  });

  test('disabled accounts and changed roles/passwords invalidate old sessions durably', async () => {
    const original = await User.collection.findOne({ _id: f.student._id });
    for (const change of [{ isActive: false }, { role: 'teacher' }, { password: 'synthetic-new-hash' }]) {
      const user = await login();
      await User.collection.updateOne({ _id: f.student._id }, { $set: change });
      try { assert.equal((await request('/api/auth/profile', user)).status, 401); }
      finally { await User.collection.replaceOne({ _id: original._id }, original); }
      assert.equal((await request('/api/auth/profile', user)).status, 401);
    }
  });

  test('temporary DB loss returns 503 without clearing a valid cookie or revoking the session', async () => {
    const user = await login();
    await mongoose.disconnect();
    try {
      const result = await request('/api/auth/profile', user);
      assert.equal(result.status, 503);
      assert.equal(result.response.headers.get('set-cookie'), null);
    } finally { await connectDB(f.replica.getUri() + '&monitorCommands=true'); }
    assert.equal((await request('/api/auth/profile', user)).status, 200);
  });

  test('wrong credentials are generic and shared per-account/client limits do not block other campus users', async () => {
    const anonymous = await bootstrap();
    for (let count = 0; count < 10; count++) {
      const result = await request('/api/auth/login', { ...anonymous, method: 'POST',
        body: { email: 'unknown@example.com', password: 'invalid-password' } });
      assert.equal(result.status, 401);
      assert.equal(result.body.message, 'Invalid email or password');
    }
    const blocked = await request('/api/auth/login', { ...anonymous, method: 'POST',
      body: { email: 'unknown@example.com', password: 'invalid-password' } });
    assert.equal(blocked.status, 429); assert.ok(Number(blocked.response.headers.get('retry-after')) > 0);
    assert.equal((await login(f.otherStudent)).status, 200);
    const stored = JSON.stringify(await counters().find().toArray());
    assert.equal(stored.includes('unknown@example.com'), false);
    assert.equal(stored.includes('127.0.0.1'), false);
  });

  test('student registration issues a rotated session while public teacher registration is denied', async () => {
    const anonymous = await bootstrap();
    const body = { name: 'New Student', email: 'new@example.com', employeeId: 'NEW01', password: 'ValidPassword1',
      role: 'student', department: 'Science', class: 'BSc', section: 'A' };
    assert.equal((await request('/api/auth/register', { ...anonymous, method: 'POST', body: { ...body, role: 'teacher' } })).status, 403);
    const result = await request('/api/auth/register', { ...anonymous, method: 'POST', body });
    assert.equal(result.status, 201);
    assert.equal('token' in result.body.data, false);
    assert.notEqual(cookieFrom(result.response), anonymous.cookie);
    const profile = await request('/api/auth/profile', { cookie: cookieFrom(result.response) });
    assert.equal(profile.body.data.user.employeeId, 'NEW01');
  });

  test('a shared limiter failure returns 503 without processing credentials or clearing cookies', async t => {
    const anonymous = await bootstrap();
    t.mock.method(AuthAttempt, 'findOneAndUpdate', () => { throw new Error('synthetic-private-database-failure'); });
    t.mock.method(console, 'error', () => {});
    const result = await request('/api/auth/login', { ...anonymous, method: 'POST', body: { email: f.student.email, password: 'synthetic-password' } });
    assert.equal(result.status, 503);
    assert.equal(result.response.headers.get('set-cookie'), null);
    assert.equal(JSON.stringify(result.body).includes('synthetic-private'), false);
    assert.equal(await sessions().countDocuments({ userId: f.student._id }), 0);
  });

  test('concurrent login and logout-all cannot revive an old session', async () => {
    const signedIn = await login();
    const anonymous = await bootstrap();
    const [fresh, out] = await Promise.all([
      request('/api/auth/login', { ...anonymous, method: 'POST', body: { email: f.student.email, password: 'synthetic-password' } }),
      request('/api/auth/logout-all', { ...signedIn, method: 'POST' }),
    ]);
    assert.equal(fresh.status, 200); assert.equal(out.status, 200);
    assert.equal((await request('/api/auth/profile', signedIn)).status, 401);
    const context = { cookie: cookieFrom(fresh.response) };
    const result = await request('/api/auth/profile', context);
    const record = await sessions().findOne({ _id: hash(raw(context.cookie)) });
    const user = await User.findById(f.student._id);
    assert.equal(result.status, record.revokedAt || record.sessionVersion !== user.sessionVersion ? 401 : 200);
  });

  test('password validation counts UTF-8 bytes instead of silently accepting bcrypt truncation', async () => {
    for (const password of ['A'.repeat(73), 'Aa1' + 'é'.repeat(35)]) {
      const anonymous = await bootstrap();
      const result = await request('/api/auth/login', { ...anonymous, method: 'POST', body: { email: f.student.email, password } });
      assert.equal(result.status, 400);
      assert.equal(JSON.stringify(result.body).includes(password), false);
    }
  });
});
