import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import connectDB from '../src/config/database.js';
import { createApp } from '../src/app.js';
import { User } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';
import * as contractTools from '../scripts/planner-contract.js';
const operationResponses = contractTools.operationResponses || {};
const operationRequests = contractTools.operationRequests || {};

const origin = 'http://127.0.0.1:3000';
const registration = { name: 'Synthetic Student', email: 'contract@example.com', employeeId: 'CONTRACT01',
  password: 'SyntheticPassword1', role: 'student', department: 'Science', class: 'BSc', section: 'A' };
const cookieFrom = response => response.headers.getSetCookie().find(value => value.startsWith('attendance_session='))?.split(';')[0];

describe('public authentication wire contract against real HTTP responses', { concurrency: false }, () => {
  const f = fixtures({ failpoints: true });
  beforeEach(async () => { await mongoose.connection.collection('authattempts').deleteMany({}); });
  const request = async (operation, path, { client, method = 'GET', body, raw, headers = {}, privacy = true, url = f.url } = {}) => {
    const response = await fetch(url + '/api/auth/' + path, { method,
      headers: { ...(client ? { Cookie: client.cookie } : {}),
        ...(!['GET', 'HEAD'].includes(method) ? { Origin: origin, 'X-CSRF-Token': client?.csrf || '', 'Content-Type': 'application/json' } : {}), ...headers },
      ...(raw !== undefined ? { body: raw } : body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    const validate = operationResponses[operation]?.[response.status];
    assert.ok(validate, `${operation}: undocumented HTTP ${response.status}`);
    assert.equal(validate(data), true, JSON.stringify(validate.errors));
    assert.ok(response.headers.get('x-request-id'));
    if (privacy) {
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    }
    return { response, body: data, cookie: cookieFrom(response), csrf: data.data?.csrfToken };
  };
  const bootstrap = async () => {
    const result = await request('getAuthCsrf', 'csrf');
    assert.equal(result.response.status, 200);
    assert.ok(result.cookie);
    assert.match(result.response.headers.get('set-cookie'), /HttpOnly/);
    assert.match(result.response.headers.get('set-cookie'), /SameSite=Lax/);
    return result;
  };
  const login = async () => {
    const result = await request('loginUser', 'login', { client: await bootstrap(), method: 'POST',
      body: { email: f.student.email, password: 'synthetic-password' } });
    assert.equal(result.response.status, 200);
    return result;
  };

  test('bootstrap, student registration, profile and nullable image expose only public fields', async () => {
    const anonymous = await bootstrap();
    const padded = { ...registration, name: ' '.repeat(60) + registration.name + ' '.repeat(60), department: '  Science  ', class: '  BSc  ', section: '  A  ', employeeId: '  CONTRACT01  ', email: '  contract@example.com  ', ignored: true };
    assert.equal(operationRequests.registerUser['application/json'](padded), true);
    const created = await request('registerUser', 'register', { client: anonymous, method: 'POST', body: padded });
    assert.equal(created.response.status, 201);
    assert.notEqual(created.cookie, anonymous.cookie);
    assert.equal(JSON.stringify(created.body).includes(created.cookie.split('=')[1]), false);
    assert.equal((await request('getUserProfile', 'profile')).response.status, 401);
    assert.equal(created.body.data.user.profileImage, null);
    const profile = await request('getUserProfile', 'profile', { client: created });
    assert.deepEqual(profile.body.data, created.body.data);
    for (const key of ['password', '_id', 'sessionVersion', 'credentialTag', 'tokenHash']) {
      const malformed = structuredClone(profile.body);
      malformed.data.user[key] = 'private';
      assert.equal(operationResponses.getUserProfile[200](malformed), false);
    }
    const teacher = await request('getUserProfile', 'profile', { client: f.clients.get(f.teacher.id) });
    assert.equal(teacher.body.data.user.role, 'teacher');
    assert.equal('class' in teacher.body.data.user, false);
    assert.equal('section' in teacher.body.data.user, false);
    const teacherWithCohort = structuredClone(teacher.body);
    teacherWithCohort.data.user.class = 'private';
    assert.equal(operationResponses.getUserProfile[200](teacherWithCohort), false);
    const legacy = await User.collection.findOneAndUpdate({ _id: f.foreignStudent._id }, { $unset: { class: '', section: '' } });
    assert.ok(legacy);
    const old = await request('getUserProfile', 'profile', { client: f.clients.get(f.foreignStudent.id) });
    assert.equal(old.response.status, 200);
    assert.equal('class' in old.body.data.user, false);
  });

  test('registration teacher policy, duplicate account and body validation keep existing errors', async () => {
    await User.createIndexes();
    const client = await bootstrap();
    const teacher = await request('registerUser', 'register', { client, method: 'POST', body: { ...registration, role: 'teacher' } });
    assert.equal(teacher.response.status, 403);
    assert.equal('code' in teacher.body, false);
    const duplicate = await request('registerUser', 'register', { client, method: 'POST', body: { ...registration, email: f.student.email } });
    assert.equal(duplicate.response.status, 400);
    assert.equal(duplicate.body.message, 'Account already exists');
    for (const body of [[], { ...registration, password: 'weak' }, { ...registration, role: 'admin' }, { ...registration, class: '' }]) {
      assert.equal((await request('registerUser', 'register', { client, method: 'POST', body })).response.status, 400);
    }
    assert.equal((await request('loginUser', 'login', { client, method: 'POST', raw: '{' })).response.status, 400);
    const encoded = await request('loginUser', 'login', { client, method: 'POST', raw: new URLSearchParams({ email: f.teacher.email, password: 'synthetic-password' }).toString(),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    assert.equal(encoded.response.status, 200);
  });

  test('canonical request schemas capture role requirements and string bounds without banning ignored keys', () => {
    const validate = operationRequests.registerUser['application/json'];
    assert.equal(validate({ ...registration, ignored: true }), true);
    assert.equal(validate({ ...registration, role: 'teacher', class: undefined, section: undefined }), true);
    for (const body of [{ ...registration, class: undefined }, { ...registration, password: 'weak' }, { ...registration, employeeId: 'a!' }, { ...registration, name: '1' }, []]) {
      assert.equal(validate(body), false);
    }
    assert.equal(operationRequests.loginUser['application/json']({ email: 'student@example.com', password: 'synthetic-password' }), true);
  });

  test('login, pagination and other/current/foreign revocation preserve public session semantics', async () => {
    const first = await login(), second = await login();
    const listed = await request('listAuthSessions', 'sessions?page=1&limit=1&subject=ignored&class=ignored&section=ignored&startDate=2026-01-01&endDate=2026-01-02&extra=ignored', { client: second });
    assert.equal(listed.response.status, 200);
    assert.equal(listed.body.data.sessions.length, 1);
    assert.ok(listed.body.data.pagination.total >= 3);
    const all = await request('listAuthSessions', 'sessions?limit=100', { client: second });
    const leaked = structuredClone(all.body);
    leaked.data.sessions[0].credentialTag = 'private';
    assert.equal(operationResponses.listAuthSessions[200](leaked), false);
    const current = all.body.data.sessions.find(row => row.current);
    const other = all.body.data.sessions.find(row => !row.current);
    const revoked = await request('revokeAuthSession', 'sessions/' + other.id, { client: second, method: 'DELETE' });
    assert.deepEqual(revoked.body.data, { currentSessionRevoked: false });
    assert.equal((await request('revokeAuthSession', 'sessions/' + other.id, { client: second, method: 'DELETE' })).response.status, 404);
    const foreign = await request('listAuthSessions', 'sessions', { client: f.clients.get(f.otherStudent.id) });
    assert.equal((await request('revokeAuthSession', 'sessions/' + foreign.body.data.sessions[0].id, { client: second, method: 'DELETE' })).response.status, 404);
    assert.equal((await request('revokeAuthSession', 'sessions/invalid', { client: second, method: 'DELETE' })).response.status, 400);
    const own = await request('revokeAuthSession', 'sessions/' + current.id, { client: second, method: 'DELETE' });
    assert.deepEqual(own.body.data, { currentSessionRevoked: true, csrfToken: null });
    assert.match(own.response.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/);
    assert.equal((await request('getUserProfile', 'profile', { client: second })).response.status, 401);
    assert.ok(first.cookie);
  });

  test('session query validator also rejects unused report filters and repeated paging keys', async () => {
    const client = await login();
    for (const query of ['page=0', 'page=01', 'page=100001', 'page=1&page=2', 'limit=101', 'startDate=2026-02-30',
      'startDate=2026-01-01&endDate=2025-01-01', 'subject=' + 'x'.repeat(101), 'section=a&section=b']) {
      assert.equal((await request('listAuthSessions', 'sessions?' + query, { client })).response.status, 400, query);
    }
  });

  test('logout and logout-all clear cookies and return explicit null CSRF', async () => {
    const first = await login();
    const out = await request('logoutUser', 'logout', { client: first, method: 'POST' });
    assert.equal(out.response.status, 200);
    assert.deepEqual(out.body.data, { csrfToken: null });
    const second = await login(), third = await login();
    const all = await request('logoutAll', 'logout-all', { client: second, method: 'POST' });
    assert.equal(all.response.status, 200);
    assert.deepEqual(all.body.data, { csrfToken: null });
    assert.equal((await request('getUserProfile', 'profile', { client: third })).response.status, 401);
  });

  test('CSRF and origin failures preserve coded and uncoded envelopes and middleware ordering', async () => {
    const client = await bootstrap();
    const csrf = await request('loginUser', 'login', { method: 'POST', raw: '{' });
    assert.equal(csrf.response.status, 403);
    assert.equal(csrf.body.code, 'CSRF_INVALID');
    const cross = await request('getAuthCsrf', 'csrf', { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(cross.response.status, 403);
    assert.equal('code' in cross.body, false);
    const cors = await request('loginUser', 'login', { client, method: 'POST', headers: { Origin: 'https://disallowed.example' }, privacy: false });
    assert.equal(cors.response.status, 403);
    assert.equal(cors.response.headers.get('cache-control'), null);
    assert.equal(cors.response.headers.get('x-robots-tag'), null);
  });

  test('login invalid credentials and attempt throttling keep uncoded 401/429', async () => {
    const client = await bootstrap();
    for (let i = 0; i < 10; i++) assert.equal((await request('loginUser', 'login', { client, method: 'POST', body: { email: 'missing-contract@example.com', password: 'wrong' } })).response.status, 401);
    const limited = await request('loginUser', 'login', { client, method: 'POST', body: { email: 'missing-contract@example.com', password: 'wrong' } });
    assert.equal(limited.response.status, 429);
    assert.equal('code' in limited.body, false);
    assert.match(limited.response.headers.get('retry-after'), /^[1-9][0-9]*$/);
  });

  test('shared CSRF/read quotas and readiness have the documented headers', async t => {
    const now = Date.now(); t.mock.method(Date, 'now', () => now);
    const client = await login();
    await request('getAuthCsrf', 'csrf', { client });
    await request('getUserProfile', 'profile', { client });
    await mongoose.connection.collection('requestcounters').updateMany({}, { $set: { count: 2000 } });
    for (const [operation, path, context] of [['getAuthCsrf', 'csrf', client], ['getAuthCsrf', 'csrf', undefined], ['getUserProfile', 'profile', client], ['listAuthSessions', 'sessions', client]]) {
      const result = await request(operation, path, { client: context });
      assert.equal(result.response.status, 429);
      assert.equal(result.body.code, 'RATE_LIMITED');
      assert.match(result.response.headers.get('retry-after'), /^[1-9][0-9]*$/);
    }
    f.app.locals.draining = true;
    try { const result = await request('getAuthCsrf', 'csrf'); assert.equal(result.response.status, 503); assert.equal(result.response.headers.get('retry-after'), '1'); }
    finally { f.app.locals.draining = false; }
    assert.equal((await request('logoutUser', 'logout', { client, method: 'POST' })).response.status, 200);
  });

  test('shared counter failures return a retryable 503 without clearing the cookie', async t => {
    t.mock.method(console, 'error', () => {});
    const client = await login();
    await mongoose.connection.db.command({ collMod: 'requestcounters', validator: { count: { $lt: 0 } }, validationLevel: 'strict' });
    try {
      const result = await request('listAuthSessions', 'sessions', { client });
      assert.equal(result.response.status, 503);
      assert.equal(result.body.message, 'Request service temporarily unavailable');
      assert.equal(result.response.headers.get('retry-after'), '1');
      assert.equal(result.response.headers.get('set-cookie'), null);
    } finally { await mongoose.connection.db.command({ collMod: 'requestcounters', validator: {} }); }
  });

  test('authority and controller failures retain distinct 503 shapes without clearing cookies', async t => {
    t.mock.method(console, 'error', () => {});
    const client = await login();
    const admin = mongoose.connection.getClient().db('admin');
    for (const [operation, path] of [['getUserProfile', 'profile'], ['getAuthCsrf', 'csrf']]) {
      await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['find'], errorCode: 2 } });
      const result = await request(operation, path, { client });
      assert.equal(result.response.status, 503);
      assert.equal(result.response.headers.get('retry-after'), null);
      assert.equal(result.response.headers.get('set-cookie'), null);
    }
  });

  test('transaction busy and uncertain outcomes are validated through real logout-all HTTP', async () => {
    const client = await login();
    const control = new mongoose.mongo.MongoClient(f.replica.getUri());
    await control.connect();
    const admin = control.db('admin');
    const clientConnection = mongoose.connection.getClient();
    let transactionSession;
    const track = event => { if (event.commandName === 'commitTransaction') transactionSession = event.command.lsid; };
    clientConnection.on('commandStarted', track);
    try {
      for (const [code, data] of [['TRANSACTION_BUSY', { failCommands: ['update'], errorCode: 112, errorLabels: ['TransientTransactionError'] }],
        ['TRANSACTION_UNCERTAIN', { failCommands: ['commitTransaction'], errorCode: 91, errorLabels: ['UnknownTransactionCommitResult'] }]]) {
        await admin.command({ configureFailPoint: 'failCommand', mode: { times: 6 }, data });
        try {
          const result = await request('logoutAll', 'logout-all', { client, method: 'POST' });
          assert.equal(result.response.status, 503);
          assert.equal(result.body.code, code);
        } finally { await admin.command({ configureFailPoint: 'failCommand', mode: 'off' }); }
      }
    } finally {
      clientConnection.off('commandStarted', track);
      if (transactionSession) await admin.command({ killSessions: [transactionSession] });
      await control.close();
      // Error 91 invalidates the application's topology; reconnect this owned
      // synthetic fixture after clearing the fault and its transaction.
      await mongoose.disconnect();
      await connectDB(f.replica.getUri() + '&monitorCommands=true');
    }
  });

  test('response budget expiry validates the global 504 envelope', async t => {
    t.mock.method(console, 'error', () => {});
    const client = await login();
    const server = createApp({ API_REQUEST_TIMEOUT_MS: '100' }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const admin = mongoose.connection.getClient().db('admin');
    try {
      await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['find'], blockConnection: true, blockTimeMS: 350 } });
      const result = await request('getUserProfile', 'profile', { client, url: `http://127.0.0.1:${server.address().port}` });
      assert.equal(result.response.status, 504);
      assert.equal(result.body.requestId, result.response.headers.get('x-request-id'));
      await delay(400);
    } finally { await admin.command({ configureFailPoint: 'failCommand', mode: 'off' }); await new Promise(resolve => server.close(resolve)); }
  });
});
