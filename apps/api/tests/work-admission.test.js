import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import { fixtures } from './helpers/fixture.js';
import { createApp } from '../src/app.js';
import { Lecture, User } from '../src/models/index.js';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import AuthSession from '../src/models/AuthSession.js';
import express from 'express';
import { createWorkAdmission, trackWork } from '../src/middleware/workAdmission.js';
import { requestBudget } from '../src/utils/requestBudget.js';

const small = { API_WORK_MAX_IN_FLIGHT: '1', API_WORK_RESERVED_MAX_IN_FLIGHT: '1', API_AUTH_MAX_IN_FLIGHT: '1' };
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const servers = [];
after(async () => { await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve)))); });
async function serve(admission, handler, { timeout = 500 } = {}) {
  const app = express();
  app.use(admission);
  app.use(requestBudget(timeout));
  app.use(trackWork(handler));
  app.use((error, req, res, next) => { if (!res.writableEnded) res.status(500).json({ error: error.message }); });
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

test('saturation rejects before downstream work, and response timeout retains unfinished work capacity', async () => {
  const hold = deferred(), entered = deferred(); let work = 0;
  const url = await serve(createWorkAdmission(small), async (req, res) => {
    work++; entered.resolve(); await hold.promise; res.json({ ok: true });
  }, { timeout: 100 });
  const first = fetch(url + '/api/attendance/mark', { method: 'POST' });
  await entered.promise;
  const overloaded = await fetch(url + '/api/attendance/mark', { method: 'POST' });
  assert.equal(overloaded.status, 503);
  assert.equal(overloaded.headers.get('retry-after'), '1');
  assert.equal(overloaded.headers.get('set-cookie'), null);
  assert.deepEqual(await overloaded.json(), { success: false, message: 'Service temporarily unavailable' });
  assert.equal((await first).status, 504);
  assert.equal((await fetch(url + '/api/attendance/mark', { method: 'POST' })).status, 503);
  assert.equal(work, 1);
  hold.resolve(); await delay(15);
  assert.equal((await fetch(url + '/api/attendance/mark', { method: 'POST' })).status, 200);
});

test('client disconnect retains unfinished work, then releases on actual settlement', async () => {
  const hold = deferred(), entered = deferred(); let work = 0;
  const url = await serve(createWorkAdmission(small), async (req, res) => {
    work++; entered.resolve(); await hold.promise; res.json({ ok: true });
  });
  const pending = httpRequest(url + '/api/lectures', { method: 'POST' });
  pending.on('error', () => {}); pending.end();
  await entered.promise; pending.destroy(); await delay(15);
  assert.equal((await fetch(url + '/api/lectures', { method: 'POST' })).status, 503);
  assert.equal(work, 1);
  hold.resolve(); await delay(15);
  assert.equal((await fetch(url + '/api/lectures', { method: 'POST' })).status, 200);
});

test('nested next handlers retain every async promise until response and outer work settle', async () => {
  const hold = deferred(), entered = deferred();
  const admission = createWorkAdmission(small);
  const app = express(); app.use(admission);
  app.use(trackWork(async (req, res, next) => { next(); entered.resolve(); await hold.promise; }));
  app.use(trackWork((req, res) => res.json({ ok: true })));
  const server = app.listen(0, '127.0.0.1'); servers.push(server); await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(url + '/api/attendance/mark')).status, 200); await entered.promise;
  assert.equal((await fetch(url + '/api/attendance/mark')).status, 503);
  hold.resolve(); await delay(15);
  assert.equal((await fetch(url + '/api/attendance/mark')).status, 200);
});

test('late handler entry after response close never starts new work', async () => {
  const hold = deferred(); let late = 0;
  const app = express(); app.use(createWorkAdmission(small)); app.use(requestBudget(100));
  // A validator/body-parser may yield between tracked application handlers.
  app.use((req, res, next) => { hold.promise.then(next); });
  app.use(trackWork((req, res) => { late++; res.json({ ok: true }); }));
  const server = app.listen(0, '127.0.0.1'); servers.push(server); await once(server, 'listening');
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/lectures`);
  assert.equal(response.status, 504); hold.resolve(); await delay(15); assert.equal(late, 0);
});

test('reserved Stop and session revocations stay available during normal and auth saturation', async () => {
  const normal = deferred(), auth = deferred(), reserve = deferred();
  const url = await serve(createWorkAdmission(small), async (req, res) => {
    await (req.path === '/api/auth/login' ? auth.promise : req.path.includes('/stop/') ? reserve.promise :
      req.path === '/api/attendance/mark' ? normal.promise : Promise.resolve());
    res.json({ ok: true });
  });
  const a = fetch(url + '/api/attendance/mark', { method: 'POST' }); await delay(15);
  const b = fetch(url + '/api/auth/login', { method: 'POST' }); await delay(15);
  assert.equal((await fetch(url + '/api/auth/register', { method: 'POST' })).status, 503);
  for (const [method, path] of [['POST', '/api/auth/logout'], ['POST', '/api/auth/logout-all'],
    ['DELETE', '/api/auth/sessions/00000000-0000-4000-8000-000000000000'],
    ['DELETE', '/api/auth/sessions/%300000000-0000-4000-8000-000000000000']]) {
    assert.equal((await fetch(url + path, { method })).status, 200);
  }
  const c = fetch(url + '/api/qr/stop/00000000-0000-4000-8000-000000000000', { method: 'POST' }); await delay(15);
  assert.equal((await fetch(url + '/api/auth/logout', { method: 'POST' })).status, 503);
  // Wrong methods and suffix tricks cannot claim the reserve.
  assert.equal((await fetch(url + '/api/auth/logout')).status, 503);
  assert.equal((await fetch(url + '/api/qr/stop/invalid/extra', { method: 'POST' })).status, 503);
  assert.equal((await fetch(url + '/api/auth/log%6fut', { method: 'POST' })).status, 503);
  assert.equal((await fetch(url + '/api/auth/sessions/%2F', { method: 'DELETE' })).status, 503);
  normal.resolve(); auth.resolve(); reserve.resolve(); await Promise.all([a, b, c]);
});

test('errors release capacity and app instances do not share permits', async () => {
  const hold = deferred(), entered = deferred();
  const first = await serve(createWorkAdmission(small), async () => { entered.resolve(); await hold.promise; throw new Error('synthetic failure'); });
  const other = await serve(createWorkAdmission(small), (req, res) => res.json({ ok: true }));
  const pending = fetch(first + '/api/lectures'); await entered.promise;
  assert.equal((await fetch(other + '/api/lectures')).status, 200);
  hold.resolve(); assert.equal((await pending).status, 500);
  assert.equal((await fetch(first + '/api/lectures')).status, 500);
});

test('strict bounded capacities reject bad deployment configuration', () => {
  for (const key of Object.keys(small)) for (const value of ['', '0', '-1', '1.5', 'NaN', '1e2', ' 1', '99999']) {
    assert.throws(() => createWorkAdmission({ ...small, [key]: value }), new RegExp(key));
  }
});

describe('native HTTP admission before database/session/hash work', { concurrency: false }, () => {
  const f = fixtures();
  let app, url;
  before(async () => {
    app = createApp({ ...small, API_REQUEST_TIMEOUT_MS: '200' });
    const server = app.listen(0, '127.0.0.1'); servers.push(server); await once(server, 'listening');
    url = `http://127.0.0.1:${server.address().port}`;
  });
  const headers = (user = f.teacher) => ({ Origin: 'http://127.0.0.1:3000', Cookie: f.clients.get(user.id).cookie,
    'X-CSRF-Token': f.clients.get(user.id).csrf, 'Content-Type': 'application/json' });
  const request = (path, { method = 'GET', body, user } = {}) => fetch(url + path, {
    method, headers: headers(user), ...(body ? { body: JSON.stringify(body) } : {}),
  });
  test('timed-out database handler retains permit, rejection makes no DB call, Stop and health stay available', async t => {
    t.mock.method(console, 'error', () => {});
    const row = await f.lecture();
    const started = (await f.request(`/api/lectures/${row.id}/start-qr`, { method: 'POST' })).body;
    const hold = deferred(), entered = deferred(), settled = deferred();
    t.after(() => hold.resolve());
    const original = Lecture.findById; let first = true;
    t.mock.method(Lecture, 'findById', function (...args) {
      const query = original.apply(this, args);
      if (first) {
        first = false; const execute = query.exec;
        query.exec = async function (...options) {
          const result = await execute.apply(this, options);
          entered.resolve(); await hold.promise; settled.resolve(); return result;
        };
      }
      return query;
    });
    const pending = request(`/api/lectures/${row.id}`); await entered.promise;
    const commands = []; const client = mongoose.connection.getClient();
    const track = event => commands.push(event.commandName); client.on('commandStarted', track);
    try {
      const rejected = await request('/api/auth/csrf');
      assert.equal(rejected.status, 503); assert.equal(rejected.headers.get('set-cookie'), null);
      assert.deepEqual(commands, []);
    } finally { client.off('commandStarted', track); }
    assert.equal((await request('/health/live')).status, 200);
    assert.equal((await request('/health/ready')).status, 200);
    const stopped = await request(`/api/qr/stop/${started.data.sessionId}`, { method: 'POST' });
    assert.equal(stopped.status, 200);
    assert.equal((await pending).status, 504);
    assert.equal((await request('/api/auth/profile')).status, 503);
    hold.resolve(); await settled.promise; await delay(20);
    assert.equal((await request('/api/auth/profile')).status, 200);
  });
  test('timeout retains permits during both CSRF and authentication database middleware', async t => {
    t.mock.method(console, 'error', () => {});
    for (const [model, method, path, httpMethod] of [[AuthSession, 'findOne', '/api/attendance/mark', 'POST'],
      [User, 'findById', '/api/auth/profile', 'GET']]) {
      const hold = deferred(), entered = deferred(), settled = deferred();
      const original = model[method];
      const mocked = t.mock.method(model, method, function (...args) {
        const query = original.apply(this, args), execute = query.exec;
        query.exec = async function (...options) {
          const result = await execute.apply(this, options);
          entered.resolve(); await hold.promise; settled.resolve(); return result;
        };
        return query;
      });
      try {
        const pending = request(path, { method: httpMethod }); await entered.promise;
        assert.equal((await pending).status, 504);
        assert.equal((await request('/api/auth/csrf')).status, 503);
      } finally {
        hold.resolve(); await settled.promise; mocked.mock.restore(); await delay(20);
      }
      assert.equal((await request('/api/auth/profile')).status, 200);
    }
  });
  test('timed-out hash retains separate auth capacity and cannot create user or cookie after settlement', async t => {
    t.mock.method(console, 'error', () => {});
    const hold = deferred(), entered = deferred(), settled = deferred(); const original = bcrypt.hash;
    t.after(() => hold.resolve());
    t.mock.method(bcrypt, 'hash', async (...args) => {
      entered.resolve(); await hold.promise;
      try { return await original(...args); } finally { settled.resolve(); }
    });
    const body = { name: 'Synthetic Admission Student', email: 'admission@example.com', employeeId: 'ADMISSION01',
      password: 'SyntheticPassword1', role: 'student', department: 'Science', class: 'BSc', section: 'A' };
    const first = request('/api/auth/register', { method: 'POST', body }); await entered.promise;
    const timedOut = await first; assert.equal(timedOut.status, 504); assert.equal(timedOut.headers.get('set-cookie'), null);
    const commands = []; const client = mongoose.connection.getClient();
    const track = event => commands.push(event.commandName); client.on('commandStarted', track);
    try {
      assert.equal((await request('/api/auth/register', { method: 'POST', body })).status, 503);
      assert.deepEqual(commands, []);
    } finally { client.off('commandStarted', track); }
    assert.equal((await request('/api/auth/profile')).status, 200);
    hold.resolve(); await settled.promise; await delay(30);
    assert.equal(await User.countDocuments({ email: body.email }), 0);
    // A failed validation now reaches auth routing, proving release without another hash.
    assert.equal((await request('/api/auth/register', { method: 'POST', body: {} })).status, 400);
  });
  test('draining rejects all API pools while liveness remains available', async () => {
    app.locals.draining = true;
    try {
      for (const [path, method] of [['/api/auth/profile', 'GET'], ['/api/auth/login', 'POST'], ['/api/auth/logout', 'POST']]) {
        const response = await request(path, { method }); assert.equal(response.status, 503);
        assert.equal(response.headers.get('retry-after'), '1');
      }
      assert.equal((await request('/health/live')).status, 200);
      assert.equal((await request('/health/ready')).status, 503);
    } finally { app.locals.draining = false; }
  });
});
