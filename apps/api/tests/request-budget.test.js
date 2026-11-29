import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { after, before, describe, test } from 'node:test';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { Lecture, User } from '../src/models/index.js';
import AttendanceAudit from '../src/models/AttendanceAudit.js';
import { fixtures } from './helpers/fixture.js';

describe('request response budgets and late-operation fences', { concurrency: false }, () => {
  const f = fixtures();
  let server, url;
  before(async () => {
    server = createApp({ API_REQUEST_TIMEOUT_MS: '200', ATTENDANCE_OVERRIDES_ENABLED: 'true' }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    url = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => { if (server) await new Promise(resolve => server.close(resolve)); });
  const headers = (user = f.teacher) => ({ Origin: 'http://127.0.0.1:3000', Cookie: f.clients.get(user.id).cookie,
    'X-CSRF-Token': f.clients.get(user.id).csrf, 'Content-Type': 'application/json' });
  const body = () => ({ lectureNumber: '77', lectureName: 'Synthetic Physics', subject: 'Physics',
    class: 'BSc', section: 'A', date: '2026-11-29', startTime: '09:00', endTime: '10:00' });
  const create = options => fetch(url + '/api/lectures', { method: 'POST', headers: headers(), body: JSON.stringify(body()), ...options });

  test('a delayed handler returns 504 and cannot begin a late insert while another request still succeeds', async t => {
    t.mock.method(console, 'error', () => {});
    t.mock.method(Lecture, 'findOne', async () => { await delay(450); return null; });
    const pending = create();
    const fast = await fetch(url + '/api/auth/profile', { headers: headers() });
    assert.equal(fast.status, 200);
    const response = await pending;
    assert.equal(response.status, 504);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('set-cookie'), null);
    const result = await response.json();
    assert.equal(result.code, 'REQUEST_TIMEOUT');
    assert.match(result.message, /Check the result before retrying/);
    assert.ok(response.headers.get('x-request-id'));
    await delay(350);
    assert.equal(await Lecture.countDocuments(), 0);
  });

  test('a disconnected caller cannot resume the handler into a new insert', async t => {
    t.mock.method(console, 'error', () => {});
    t.mock.method(Lecture, 'findOne', async () => { await delay(450); return null; });
    await assert.rejects(create({ signal: AbortSignal.timeout(80) }), error => ['TimeoutError', 'AbortError'].includes(error.name));
    await delay(500);
    assert.equal(await Lecture.countDocuments(), 0);
  });

  test('an expired detail read cannot dispatch later queries or aggregations', async t => {
    t.mock.method(console, 'error', () => {});
    const lecture = await f.lecture();
    t.mock.method(Lecture, 'findById', async () => { await delay(450); return lecture; });
    const lateReads = [];
    const client = mongoose.connection.getClient();
    const track = event => {
      if (event.commandName === 'aggregate' || (event.commandName === 'find' && event.command.find === 'qrsessions')) lateReads.push(event.command);
    };
    client.on('commandStarted', track);
    try {
      const response = await fetch(`${url}/api/lectures/${lecture.id}`, { headers: headers() });
      assert.equal(response.status, 504);
      await delay(350);
      assert.deepEqual(lateReads, []);
    } finally { client.off('commandStarted', track); }
  });

  test('a delayed password hash cannot create an account or rotate its caller session after timeout', async t => {
    t.mock.method(console, 'error', () => {});
    const hash = bcrypt.hash;
    t.mock.method(bcrypt, 'hash', async (...args) => { await delay(450); return hash(...args); });
    const response = await fetch(url + '/api/auth/register', { method: 'POST', headers: headers(f.otherTeacher), body: JSON.stringify({
      name: 'Synthetic Budget Student', email: 'budget-student@example.com', employeeId: 'BUDGET01',
      role: 'student', department: 'Science', class: 'BSc', section: 'A', password: 'SyntheticPassword1',
    }) });
    assert.equal(response.status, 504);
    assert.equal(response.headers.get('set-cookie'), null);
    await delay(850);
    assert.equal(await User.countDocuments({ email: 'budget-student@example.com' }), 0);
  });

  test('an expired correction callback aborts attendance and audit together before commit', async t => {
    t.mock.method(console, 'error', () => {});
    const lecture = await f.lecture();
    assert.equal((await f.request(`/api/lectures/${lecture.id}/start-qr`, { method: 'POST' })).status, 200);
    const insert = AttendanceAudit.create;
    t.mock.method(AttendanceAudit, 'create', async function (...args) {
      const result = await insert.apply(this, args);
      await delay(450);
      return result;
    });
    const response = await fetch(`${url}/api/attendance/lecture/${lecture.id}/student/${f.student.id}/override`, {
      method: 'PUT', headers: headers(), body: JSON.stringify({ status: 'present', reason: 'Synthetic review', expectedRevision: null }),
    });
    assert.equal(response.status, 504);
    await delay(400);
    assert.equal(await mongoose.connection.collection('attendances').countDocuments(), 0);
    assert.equal(await AttendanceAudit.countDocuments(), 0);
  });

  test('an incomplete request body gets a bounded response without reaching a mutation', async () => {
    const pending = httpRequest(url + '/api/lectures', { method: 'POST', headers: { ...headers(), 'Content-Length': '1000' } });
    const result = new Promise((resolve, reject) => {
      pending.on('response', response => { response.resume(); response.on('end', () => resolve(response.statusCode)); });
      pending.on('error', reject);
    });
    pending.write('{');
    try { assert.equal(await result, 504); }
    finally { pending.destroy(); }
    assert.equal(await Lecture.countDocuments(), 0);
  });

  test('invalid response budgets fail startup instead of disabling deadlines', () => {
    for (const value of ['', '0', '99', '8001', 'NaN', '1.5']) {
      assert.throws(() => createApp({ API_REQUEST_TIMEOUT_MS: value }), /API_REQUEST_TIMEOUT_MS/);
    }
  });
});
