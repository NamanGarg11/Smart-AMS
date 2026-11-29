import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import mongoose from 'mongoose';
import { on } from 'node:events';
import { Lecture, User } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';

// Real HTTP requests and disposable MongoDB: malformed input must not be cast or persisted.
describe('API request validation', { concurrency: false }, () => {
  const f = fixtures({ failpoints: true });
  const input = () => ({ lectureNumber: '2', lectureName: 'Mechanics', subject: 'Physics',
    class: 'BSc', section: 'A', date: '2026-11-29', startTime: '09:00', endTime: '10:00' });
  const authRequest = async (path, body) => {
    const bootstrap = await fetch(f.url + '/api/auth/csrf');
    const cookie = bootstrap.headers.getSetCookie()[0].split(';')[0];
    const csrf = (await bootstrap.json()).data.csrfToken;
    const response = await fetch(f.url + path, { method: 'POST',
      headers: { Origin: 'http://127.0.0.1:3000', Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const registration = () => ({ name: 'New Student', email: 'new@example.com', employeeId: 'NEW01',
    password: 'ValidPassword1', role: 'student', department: 'Science', class: 'BSc', section: 'A' });

  test('all lecture identifier routes reject malformed IDs before lecture database commands', async () => {
    const commands = [];
    const capture = event => {
      if (['lectures', 'qrsessions', 'sessionevidences'].includes(event.command[event.commandName])) commands.push(event);
    };
    mongoose.connection.getClient().on('commandStarted', capture);
    try {
      for (const id of ['not-an-id', 'abcdefghijkl', 'a'.repeat(25), '%7B%22%24ne%22%3Anull%7D']) {
        for (const [method, suffix] of [['GET', ''], ['PUT', ''], ['DELETE', ''], ['POST', '/start-qr']]) {
          const result = await f.request(`/api/lectures/${id}${suffix}`, { method, ...(method === 'PUT' ? { body: { lectureName: 'Updated' } } : {}) });
          assert.equal(result.status, 400, `${method} ${id}${suffix}`);
        }
      }
      assert.equal(commands.length, 0);
    } finally { mongoose.connection.getClient().off('commandStarted', capture); }
    assert.equal((await f.request('/api/lectures/aaaaaaaaaaaaaaaaaaaaaaaa')).status, 404);
  });

  test('QR routes reject malformed session UUIDs before QR database commands', async () => {
    const commands = [];
    const capture = event => {
      if (['qrsessions', 'sessionevidences'].includes(event.command[event.commandName])) commands.push(event);
    };
    mongoose.connection.getClient().on('commandStarted', capture);
    try {
      for (const id of ['not-a-session', 'a'.repeat(36), '00000000-0000-0000-0000-00000000000z']) {
        for (const [action, method] of [['status', 'GET'], ['refresh', 'POST'], ['stop', 'POST']]) {
          assert.equal((await f.request(`/api/qr/${action}/${id}`, { method })).status, 400, `${action} ${id}`);
        }
      }
      assert.equal(commands.length, 0);
    } finally { mongoose.connection.getClient().off('commandStarted', capture); }
    assert.equal((await f.request('/api/qr/status/00000000-0000-4000-8000-000000000000')).status, 404);
  });

  test('lecture creation rejects missing dates, invalid calendar days, timestamps and non-normalized time ranges', async () => {
    const missing = input(); delete missing.date;
    for (const body of [missing, ...['2026-02-29', '2026-04-31', '2026-2-01', '2026-11-29T00:00:00Z', 'invalid', null, 123].map(date => ({ ...input(), date })),
      ...[{ startTime: '9:00' }, { startTime: '24:00' }, { endTime: '09:00' }, { endTime: '08:59' }, { startTime: ['09:00'] }].map(change => ({ ...input(), ...change }))]) {
      assert.equal((await f.request('/api/lectures', { method: 'POST', body })).status, 400, JSON.stringify(body));
    }
    assert.equal(await Lecture.countDocuments(), 0);
  });

  test('lecture creation rejects non-object bodies, unknown or protected fields and coerced or unbounded text', async () => {
    for (const body of [[], [input()], { ...input(), status: 'active' }, { ...input(), teacherId: f.otherTeacher.id },
      { ...input(), $set: { status: 'active' } }, { ...input(), surprise: true },
      ...['lectureNumber', 'lectureName', 'subject', 'class', 'section'].flatMap(field =>
        [123, ['Physics'], { $ne: null }, '', ' '.repeat(3), 'x'.repeat(['lectureNumber', 'section'].includes(field) ? 51 : 101)].map(value => ({ ...input(), [field]: value })))]) {
      assert.equal((await f.request('/api/lectures', { method: 'POST', body })).status, 400, JSON.stringify(body));
    }
    assert.equal(await Lecture.countDocuments(), 0);
  });

  test('valid lecture creation trims text, stores the request day at midnight UTC and detects existing same-day lectures', async () => {
    const first = await f.request('/api/lectures', { method: 'POST', body: { ...input(), date: '2028-02-29', lectureNumber: ' 2 ', subject: ' Physics ' } });
    assert.equal(first.status, 201);
    assert.equal(first.body.data.lecture.date, '2028-02-29T00:00:00.000Z');
    assert.equal(first.body.data.lecture.lectureNumber, '2');
    assert.equal(first.body.data.lecture.subject, 'Physics');
    assert.equal(first.body.data.lecture.teacherId, f.teacher.id);
    assert.equal(first.body.data.lecture.status, 'scheduled');
    assert.equal((await f.request('/api/lectures', { method: 'POST', body: { ...input(), date: '2028-02-29' } })).status, 400);
    await f.lecture({ lectureNumber: '2', date: new Date('2026-11-29T08:15:00Z') });
    assert.equal((await f.request('/api/lectures', { method: 'POST', body: input() })).status, 400);
    assert.equal((await f.request('/api/lectures', { method: 'POST', body: { ...input(), date: '2026-11-30' } })).status, 201);
  });

  test('duplicate lookup follows Asia/Kolkata day boundaries for legacy timestamped dates', async () => {
    for (const [lectureNumber, date, expected] of [
      ['edge-before', '2026-11-28T18:29:59.999Z', 201],
      ['edge-start', '2026-11-28T18:30:00.000Z', 400],
      ['edge-end', '2026-11-29T18:30:00.000Z', 201],
    ]) {
      await f.lecture({ lectureNumber, date: new Date(date) });
      assert.equal((await f.request('/api/lectures', { method: 'POST', body: { ...input(), lectureNumber } })).status, expected, date);
    }
  });

  test('partial updates compare legacy single-hour stored times numerically and preserve them when omitted', async () => {
    const lecture = await f.lecture({ startTime: '9:00' });
    const result = await f.request(`/api/lectures/${lecture.id}`, { method: 'PUT', body: { lectureName: 'Updated Physics' } });
    assert.equal(result.status, 200);
    assert.equal(result.body.data.lecture.startTime, '9:00');
    assert.equal((await f.request(`/api/lectures/${lecture.id}`, { method: 'PUT', body: { endTime: '08:59' } })).status, 400);
    assert.equal((await Lecture.findById(lecture._id)).endTime, '10:00');
  });

  test('lecture partial updates validate supplied values and merged time range without modifying rejected requests', async () => {
    const lecture = await f.lecture();
    for (const body of [{}, [], { lectureName: 42 }, { lectureName: ['Changed'] }, { subject: { $ne: null } },
      { subject: ' ' }, { section: 'x'.repeat(101) }, { lectureName: 'ab' }, { date: null }, { date: '2026-02-29' },
      { startTime: '10:00' }, { endTime: '09:00' }, { startTime: '9:00' }, { endTime: '08:00' },
      { lectureName: 'Changed', roster: [] }, { $set: { lectureName: 'Changed' } }, { lectureName: 'Changed', unknown: 'x' }]) {
      assert.equal((await f.request(`/api/lectures/${lecture.id}`, { method: 'PUT', body })).status, 400, JSON.stringify(body));
      const stored = await Lecture.findById(lecture._id);
      assert.equal(stored.lectureName, 'Physics');
      assert.equal(stored.startTime, '09:00');
      assert.equal(stored.endTime, '10:00');
      assert.equal(stored.date.toISOString(), '2026-11-28T00:00:00.000Z');
    }
    const result = await f.request(`/api/lectures/${lecture.id}`, { method: 'PUT', body: {
      lectureName: ' Updated Physics ', date: '2028-02-29', startTime: '11:00', endTime: '12:00' } });
    assert.equal(result.status, 200);
    assert.equal(result.body.data.lecture.lectureName, 'Updated Physics');
    assert.equal(result.body.data.lecture.date, '2028-02-29T00:00:00.000Z');
    assert.equal((await f.request(`/api/lectures/${lecture.id}`, { method: 'PUT', body: { startTime: '11:30' } })).status, 200);
  });

  test('a concurrent timing change cannot make a validated partial update persist an invalid range', async () => {
    const lecture = await f.lecture();
    const admin = mongoose.connection.db.admin();
    await admin.command({ configureFailPoint: 'failCommand', mode: 'alwaysOn',
      data: { failCommands: ['findAndModify'], blockConnection: true, blockTimeMS: 200 } });
    const client = mongoose.connection.getClient();
    const commands = on(client, 'commandStarted', { signal: AbortSignal.timeout(3000) });
    const pending = f.request(`/api/lectures/${lecture.id}`, { method: 'PUT', body: { startTime: '09:45' } });
    try {
      for await (const [event] of commands) {
        if (event.commandName === 'findAndModify' && event.command.findAndModify === 'lectures') {
          // Another valid writer shortens the lecture after the HTTP handler has validated 09:45 < 10:00.
          await Lecture.updateOne({ _id: lecture._id }, { $set: { endTime: '09:30' } });
          break;
        }
      }
      assert.equal((await pending).status, 409);
      const stored = await Lecture.findById(lecture._id);
      assert.equal(stored.startTime, '09:00');
      assert.equal(stored.endTime, '09:30');
    } finally {
      await commands.return();
      await admin.command({ configureFailPoint: 'failCommand', mode: 'off' });
      await pending;
    }
  });

  test('oversized JSON and form bodies return a safe 413 before any lecture or identity mutation', async () => {
    const users = await User.countDocuments();
    const json = await f.request('/api/lectures', { method: 'POST', body: { ...input(), subject: 'x'.repeat(65536) } });
    assert.equal(json.status, 413);
    assert.deepEqual(json.body, { success: false, message: 'Request body is too large' });
    const teacher = f.clients.get(f.teacher.id);
    const form = await fetch(f.url + '/api/auth/register', { method: 'POST',
      headers: { Origin: 'http://127.0.0.1:3000', Cookie: teacher.cookie, 'X-CSRF-Token': teacher.csrf,
        'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...registration(), name: 'x'.repeat(65536) }) });
    assert.equal(form.status, 413);
    assert.deepEqual(await form.json(), { success: false, message: 'Request body is too large' });
    assert.equal(await Lecture.countDocuments(), 0);
    assert.equal(await User.countDocuments(), users);
    // The existing maximum QR string remains below the parser ceiling (invalid protocol data still gets a normal 400).
    assert.equal((await f.request('/api/attendance/mark', { user: f.student, method: 'POST', body: { qrData: 'x'.repeat(4096) } })).status, 400);
  });

  test('valid update requests retain ownership, role, student eligibility and lifecycle policies', async () => {
    const lecture = await f.lecture();
    assert.equal((await f.request(`/api/lectures/${lecture.id}`, { user: f.otherTeacher, method: 'PUT', body: { lectureName: 'Changed' } })).status, 403);
    assert.equal((await f.request(`/api/lectures/${lecture.id}`, { user: f.student, method: 'PUT', body: { lectureName: 'Changed' } })).status, 403);
    assert.equal((await f.request(`/api/lectures/${lecture.id}`, { user: f.foreignStudent })).status, 403);
    assert.equal((await f.request(`/api/lectures/${lecture.id}`, { user: f.student })).status, 200);
    for (const status of ['active', 'completed']) {
      await Lecture.updateOne({ _id: lecture._id }, { $set: { status } });
      assert.equal((await f.request(`/api/lectures/${lecture.id}`, { method: 'PUT', body: { lectureName: 'Changed' } })).status, 400);
    }
    assert.equal((await Lecture.findById(lecture._id)).lectureName, 'Physics');
  });

  test('registration rejects non-scalar fields and oversized cohort data before account creation', async () => {
    for (const body of [[], [registration()], { ...registration(), class: 'x'.repeat(101) }, { ...registration(), section: 'x'.repeat(51) },
      ...['name', 'email', 'employeeId', 'department', 'class', 'section', 'role', 'password'].flatMap(field =>
        [123, ['ValidPassword1'], { $ne: null }].map(value => ({ ...registration(), [field]: value })))]) {
      assert.equal((await authRequest('/api/auth/register', body)).status, 400, JSON.stringify(body));
    }
    assert.equal(await User.countDocuments({ email: 'new@example.com' }), 0);
  });

  test('login rejects array or object credentials instead of authenticating after coercion', async () => {
    for (const body of [{ email: [f.teacher.email], password: 'synthetic-password' }, [], [{ email: f.teacher.email, password: 'synthetic-password' }], { email: f.teacher.email, password: ['synthetic-password'] },
      { email: { $ne: null }, password: 'synthetic-password' }, { email: f.teacher.email, password: { $ne: null } }]) {
      assert.equal((await authRequest('/api/auth/login', body)).status, 400, JSON.stringify(body));
    }
  });
});
