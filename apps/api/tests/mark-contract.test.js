import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { Attendance, Lecture, QRSession, User } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';
import { operationResponses } from '../scripts/planner-contract.js';

const privateMarkFields = ['ipAddress', 'userAgent', 'qrProtocol', 'qrSessionId', 'qrKeyId', 'qrSlot',
  'writePreparedAt', 'validationDelayMs', 'lastCorrectedBy', '__v'];
const assertPublicMark = row => {
  for (const key of [...privateMarkFields, 'syntheticUnexpected']) assert.equal(key in row, false, `${key} must stay private`);
};

describe('student marking and retired QR wire contracts against real HTTP', { concurrency: false }, () => {
  const f = fixtures({ overrides: true, failpoints: true });
  const request = async (operation, { user = f.student, body, raw, headers = {}, id = 'not-a-uuid', privacy = true } = {}) => {
    const client = user && f.clients.get(user.id);
    const response = await fetch(f.url + (operation === 'markAttendance' ? '/api/attendance/mark' : `/api/attendance/qr/${id}`), {
      method: operation === 'markAttendance' ? 'POST' : 'GET',
      headers: { Origin: 'http://127.0.0.1:3000', ...(client ? { Cookie: client.cookie, 'X-CSRF-Token': client.csrf } : {}),
        'Content-Type': 'application/json', ...headers },
      ...(raw !== undefined ? { body: raw } : body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const value = await response.json();
    if (operation === 'markAttendance' && response.status === 200) assertPublicMark(value.data.attendance);
    const validate = operationResponses[operation]?.[response.status];
    assert.ok(validate, `${operation}: undocumented HTTP ${response.status}`);
    assert.equal(validate(value), true, JSON.stringify(validate.errors));
    assert.ok(response.headers.get('x-request-id'));
    if (privacy) { assert.equal(response.headers.get('cache-control'), 'no-store'); assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow'); }
    return { response, body: value };
  };
  const start = async () => {
    const lecture = await f.lecture();
    const response = await f.request(`/api/lectures/${lecture.id}/start-qr`, { method: 'POST' });
    assert.equal(response.status, 200);
    return { lecture, ...response.body.data };
  };
  const mark = (qrData, options = {}) => request('markAttendance', { body: { qrData }, ...options });

  test('fresh signed scan projects public fields and retains private evidence in storage', async () => {
    const started = await start();
    const result = await mark(started.qrData);
    assert.equal(result.response.status, 200); assert.equal(result.body.alreadyMarked, false);
    const row = result.body.data.attendance;
    assert.equal(row.studentId, f.student.id); assert.equal(row.status, 'present');
    assert.equal(row.source, 'QR_SCAN'); assert.equal(row.revision, 0); assert.equal(row.markedAt, row.acceptedAt);
    assert.equal(row.studentName, 'Student'); assert.equal(row.studentEmployeeId, 'S001');
    assert.equal(row.lectureId, started.lecture.id); assert.equal(row.lectureName, 'Physics');
    assert.equal(row.class, 'BSc'); assert.equal(row.section, 'A');
    assert.equal(row.teacherId, f.teacher.id); assert.equal(row.teacherName, 'Teacher');
    assert.equal(row.markedBy, 'QR_SCAN'); assert.ok(row.createdAt); assert.ok(row.updatedAt);
    const stored = await Attendance.findById(row._id);
    assert.equal(stored.qrProtocol, 'hmac-v1'); assert.equal(stored.qrSessionId, started.sessionId);
    assert.equal(stored.qrKeyId, 'fixture_a'); assert.equal(stored.qrSlot, JSON.parse(started.qrData).slot);
    assert.equal(stored.__v, 0); assert.equal(stored.ipAddress, '127.0.0.1'); assert.ok(stored.userAgent);
    assert.ok(stored.writePreparedAt); assert.equal(stored.validationDelayMs >= 0 && stored.validationDelayMs <= 2000, true);
    assert.deepEqual(result.body.data.lecture, { lectureName: 'Physics', subject: 'Physics', teacherName: 'Teacher', date: '2026-11-28T00:00:00.000Z', startTime: '09:00' });
    for (const select of [b => b, b => b.data, b => b.data.attendance, b => b.data.lecture]) {
      const changed = structuredClone(result.body); select(changed).unexpected = true;
      assert.equal(operationResponses.markAttendance[200](changed), false);
    }
  });

  test('recovery returns the current corrected absent record before signature/liveness checks without rewriting evidence', async () => {
    const started = await start(); const first = await mark(started.qrData);
    const corrected = await f.clients.get(f.teacher.id).request(`/api/attendance/lecture/${started.lecture.id}/student/${f.student.id}/override`, {
      method: 'PUT', body: { status: 'absent', reason: 'Synthetic review correction', expectedRevision: 0 },
    });
    assert.equal(corrected.status, 200);
    assert.equal((await f.request(`/api/qr/stop/${started.sessionId}`, { method: 'POST' })).status, 200);
    await QRSession.deleteOne({ sessionId: started.sessionId });
    const parseableButInvalid = JSON.stringify({ ...JSON.parse(started.qrData), token: '0'.repeat(64), timestamp: 0, slot: 0, sessionId: randomUUID() });
    const before = await Attendance.collection.findOne({ _id: new mongoose.Types.ObjectId(first.body.data.attendance._id) });
    await Attendance.collection.updateOne({ _id: before._id }, { $set: { syntheticUnexpected: 'private synthetic evidence' } });
    before.syntheticUnexpected = 'private synthetic evidence';
    assert.equal((await Attendance.findById(before._id)).toJSON().syntheticUnexpected, 'private synthetic evidence',
      'native fields survive hydration and would leak through document JSON');
    const replay = await mark(parseableButInvalid); const row = replay.body.data.attendance;
    assert.equal(replay.response.status, 200); assert.equal(replay.body.alreadyMarked, true);
    assert.equal(row._id, first.body.data.attendance._id); assert.equal(row.status, 'absent');
    assert.equal(row.revision, 1); assert.equal(row.markedBy, 'TEACHER_OVERRIDE');
    assert.ok(row.lastCorrectedAt); assert.equal(row.source, 'QR_SCAN');
    assert.equal(row.acceptedAt, first.body.data.attendance.acceptedAt);
    assert.equal(row.createdAt, first.body.data.attendance.createdAt);
    assert.equal(before.lastCorrectedBy.toString(), f.teacher.id);
    assert.deepEqual(await Attendance.collection.findOne({ _id: before._id }), before);
    assert.equal(await Attendance.countDocuments(), 1);
    assert.equal((await mark(parseableButInvalid, { user: f.otherStudent })).response.status, 400);
    const malformedReplay = await mark(JSON.stringify({ ...JSON.parse(parseableButInvalid), token: 'not-hex' }));
    assert.equal(malformedReplay.response.status, 400);
    assert.equal((await mark(parseableButInvalid, { user: f.foreignStudent })).response.status, 403);
    await Lecture.deleteOne({ _id: started.lecture._id });
    assert.equal((await mark(parseableButInvalid)).response.status, 404);
  });

  test('manual and historical recovery preserves public omission, nulls and hydration defaults', async () => {
    const started = await start();
    const corrected = await f.clients.get(f.teacher.id).request(`/api/attendance/lecture/${started.lecture.id}/student/${f.student.id}/override`, {
      method: 'PUT', body: { status: 'late', reason: 'Synthetic manual attendance', expectedRevision: null },
    });
    assert.equal(corrected.status, 200);
    let row = (await mark(started.qrData)).body.data.attendance;
    assert.equal(row.source, 'TEACHER_OVERRIDE'); assert.equal('qrSessionId' in row, false);
    assert.equal('qrProtocol' in row, false); assert.equal('acceptedAt' in row, false);
    assert.equal(row.status, 'late'); assert.equal(row.revision, 1);
    assert.equal(row.markedBy, 'TEACHER_OVERRIDE');
    const historical = ['source','acceptedAt','writePreparedAt','validationDelayMs','qrProtocol','qrKeyId','qrSlot','qrSessionId','lastCorrectedAt','lastCorrectedBy','createdAt','updatedAt','__v'];
    await Attendance.collection.updateOne({ _id: new mongoose.Types.ObjectId(row._id) }, { $unset: Object.fromEntries(historical.map(key => [key, ''])) });
    row = (await mark(started.qrData)).body.data.attendance;
    for (const key of historical) assert.equal(key in row, false, key);
    await Attendance.collection.updateOne({ _id: new mongoose.Types.ObjectId(row._id) }, { $set: Object.fromEntries([...historical, 'status','markedAt','markedBy','revision','ipAddress','userAgent'].map(key => [key,null])) });
    row = (await mark(started.qrData)).body.data.attendance;
    for (const key of ['source','acceptedAt','lastCorrectedAt','createdAt','updatedAt','status','markedAt','markedBy','revision']) assert.equal(row[key], null, key);
    await Attendance.collection.updateOne({ _id: new mongoose.Types.ObjectId(row._id) }, { $unset: { status: '', markedBy: '', revision: '', markedAt: '' } });
    row = (await mark(started.qrData)).body.data.attendance;
    assert.equal(row.status, 'present'); assert.equal(row.markedBy, 'QR_SCAN'); assert.equal(row.revision, 0);
    assert.equal(Number.isNaN(Date.parse(row.markedAt)), false);
  });

  test('legacy concurrent inserts and E11000 winners share the public projection', { timeout: 15000 }, async t => {
    const lecture = await f.lecture(); const sessionId = randomUUID(), token = randomUUID(), now = Date.now();
    const qrData = JSON.stringify({ sessionId, lectureId: lecture.id, token, timestamp: now });
    await QRSession.create({ sessionId, lectureId: lecture._id, protocol: 'legacy-uuid-v1', qrData, currentToken: token,
      startTime: new Date(now), endTime: new Date(now + 60000), tokenGeneratedAt: new Date(now) });
    const original = Attendance.findOne; let reads = 0, release;
    const gate = new Promise(resolve => { release = resolve; });
    t.mock.method(Attendance, 'findOne', async function(...args) {
      const row = await original.apply(this, args);
      if (++reads <= 4) { if (reads === 4) release(); await gate; }
      return row;
    });
    t.signal.addEventListener('abort', release, { once: true });
    const requests = Array.from({ length: 4 }, () => mark(qrData));
    try {
      const results = await Promise.all(requests);
      assert.equal(reads, 7, 'four initial misses and three actual E11000 winner reads');
      assert.equal(results.filter(result => result.body.alreadyMarked === false).length, 1);
      assert.equal(results.filter(result => result.body.alreadyMarked === true).length, 3);
      assert.equal(new Set(results.map(result => result.body.data.attendance._id)).size, 1);
      assert.equal((await Attendance.collection.findOne()).qrProtocol, 'legacy-uuid-v1');
      assert.equal('qrKeyId' in results[0].body.data.attendance, false);
      assert.equal('qrSlot' in results[0].body.data.attendance, false);
      assert.equal(await Attendance.countDocuments(), 1);
    } finally {
      release();
      await Promise.allSettled(requests);
      t.signal.removeEventListener('abort', release);
    }
  });

  test('body and QR validation reject malformed consumed values while unknown fields and URL-encoded input are accepted', async () => {
    const started = await start(); const scan = JSON.parse(started.qrData);
    for (const qrData of [null, {}, [], 12, '', '123456789', 'not-json!!', 'null'.padEnd(10), '[]'.padEnd(10),
      JSON.stringify({ ...scan, lectureId: { $ne: null } }), JSON.stringify({ ...scan, timestamp: '0' }),
      JSON.stringify({ ...scan, timestamp: -1 }), JSON.stringify({ ...scan, slot: 0.5 }),
      JSON.stringify({ ...scan, protocol: 'future' }), JSON.stringify({ ...scan, token: '0'.repeat(64) }),
      JSON.stringify({ ...scan, teacherId: f.otherTeacher.id }), JSON.stringify({ ...scan, keyId: 'unknown_key' })]) {
      assert.equal((await mark(qrData)).response.status, 400);
    }
    const padded = JSON.stringify({ ...scan, ignored: '😀'.repeat(2050) });
    const parserRejected = await mark(padded);
    assert.equal(parserRejected.response.status, 400); assert.equal(parserRejected.body.message, 'Invalid QR code format');
    const variationInput = 'x\uFE0F'.repeat(5);
    const routeRejected = await mark(variationInput);
    assert.equal(routeRejected.body.message, 'Validation failed');
    assert.equal((await mark('x'.repeat(4097))).body.message, 'Validation failed');
    assert.equal((await mark('x'.repeat(4096))).body.message, 'Invalid QR code format');
    assert.equal(await Attendance.countDocuments(), 0);
    const unknown = JSON.stringify({ ...scan, ignored: { studentId: f.otherStudent.id } });
    const accepted = await mark(unknown, { body: { qrData: unknown, studentId: f.otherStudent.id, ignored: true } });
    assert.equal(accepted.response.status, 200); assert.equal(accepted.body.data.attendance.studentId, f.student.id);
    const encoded = await mark(unknown, { user: f.otherStudent, raw: new URLSearchParams({ qrData: unknown, ignored: 'yes' }).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    assert.equal(encoded.response.status, 200); assert.equal(encoded.body.data.attendance.studentId, f.otherStudent.id);
  });

  test('recovery still respects frozen eligibility and fallback current cohort while isolating authenticated student keys', async () => {
    const started = await start(); await mark(started.qrData);
    await User.updateOne({ _id: f.student._id }, { section: 'B' });
    try {
      assert.equal((await mark(started.qrData)).response.status, 200);
      await Lecture.updateOne({ _id: started.lecture._id }, { $unset: { rosterFrozenAt: '', roster: '' } });
      assert.equal((await mark(started.qrData)).response.status, 403);
    } finally { await User.updateOne({ _id: f.student._id }, { section: 'A' }); }
    const second = await mark(started.qrData, { user: f.otherStudent });
    assert.equal(second.response.status, 200); assert.equal(second.body.alreadyMarked, false);
    assert.equal(second.body.data.attendance.studentId, f.otherStudent.id);
  });

  test('unsafe checks precede parsing/authentication and parser/CORS/role failures retain their envelopes', async () => {
    const started = await start();
    const csrf = await mark(started.qrData, { raw: '{', headers: { 'X-CSRF-Token': '' } });
    assert.equal(csrf.response.status, 403); assert.equal(csrf.body.code, 'CSRF_INVALID');
    assert.equal((await mark(started.qrData, { headers: { Cookie: '' } })).response.status, 403);
    assert.equal((await mark(started.qrData, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).response.status, 403);
    assert.equal((await mark(started.qrData, { user: f.teacher })).response.status, 403);
    const anonymous = await fetch(f.url + '/api/auth/csrf');
    const anonymousCsrf = (await anonymous.json()).data.csrfToken;
    const anonymousCookie = anonymous.headers.getSetCookie().find(value => value.startsWith('attendance_session='))?.split(';')[0];
    assert.ok(anonymousCookie);
    assert.equal((await mark(started.qrData, { user: null, headers: { Cookie: anonymousCookie, 'X-CSRF-Token': anonymousCsrf } })).response.status, 401);
    assert.equal((await mark(started.qrData, { raw: '{' })).response.status, 400);
    assert.equal((await mark(started.qrData, { raw: JSON.stringify({ qrData: 'x'.repeat(65536) }) })).response.status, 413);
    const cors = await mark(started.qrData, { headers: { Origin: 'https://disallowed.example' }, privacy: false });
    assert.equal(cors.response.status, 403); assert.equal(cors.response.headers.get('cache-control'), null);
    assert.equal(cors.response.headers.get('x-robots-tag'), null);
  });

  test('retired student QR retrieval is documented even for a non-UUID segment', async () => {
    const result = await request('getRetiredStudentQR');
    assert.equal(result.response.status, 403);
    assert.equal(result.body.message, 'Students cannot retrieve live QR tokens');
    for (const id of [randomUUID(), 'UPPERCASE', 'x'.repeat(100)]) {
      assert.equal((await request('getRetiredStudentQR', { id, user: f.foreignStudent })).response.status, 403);
    }
    assert.equal((await request('getRetiredStudentQR', { user: null })).response.status, 401);
    assert.equal((await request('getRetiredStudentQR', { user: f.teacher })).response.status, 403);
    assert.equal((await request('getRetiredStudentQR', { headers: { Origin: '', 'X-CSRF-Token': '' } })).response.status, 403);
    const started = await start(); const before = (await QRSession.findOne()).toObject();
    assert.equal((await request('getRetiredStudentQR', { id: started.sessionId })).response.status, 403);
    assert.deepEqual((await QRSession.findOne()).toObject(), before);
  });

  test('scan/read admission, draining and authority failure preserve retry/cookie semantics', async t => {
    const now = Date.now(); t.mock.method(Date, 'now', () => now); const started = await start();
    await mark(started.qrData); await request('getRetiredStudentQR');
    await mongoose.connection.collection('requestcounters').updateMany({}, { $set: { count: 2000 } });
    for (const operation of ['markAttendance','getRetiredStudentQR']) {
      const result = await request(operation, { body: operation === 'markAttendance' ? { qrData: started.qrData } : undefined });
      assert.equal(result.response.status, 429); assert.match(result.response.headers.get('retry-after'), /^[1-9][0-9]*$/);
      assert.equal(result.response.headers.get('set-cookie'), null);
    }
    f.app.locals.draining = true;
    try { for (const operation of ['markAttendance','getRetiredStudentQR']) {
      const result = await request(operation, { body: operation === 'markAttendance' ? { qrData: started.qrData } : undefined });
      assert.equal(result.response.status, 503); assert.equal(result.response.headers.get('retry-after'), '1');
    } } finally { f.app.locals.draining = false; }
    t.mock.method(console, 'error', () => {});
    const admin = mongoose.connection.getClient().db('admin');
    await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['find'], errorCode: 2 } });
    try {
      const result = await request('getRetiredStudentQR');
      assert.equal(result.response.status, 503); assert.equal(result.body.message, 'Session service temporarily unavailable');
      assert.equal(result.response.headers.get('retry-after'), null); assert.equal(result.response.headers.get('set-cookie'), null);
    } finally { await admin.command({ configureFailPoint: 'failCommand', mode: 'off' }); }
  });

  test('actual insert failure exposes the controller fallback without database internals', async t => {
    t.mock.method(console, 'error', () => {}); const started = await start();
    await mongoose.connection.db.command({ collMod: 'attendances', validator: { studentName: { $eq: 'synthetic-impossible' } }, validationLevel: 'strict' });
    try {
      const result = await mark(started.qrData); assert.equal(result.response.status, 500);
      assert.equal(result.body.message, 'Error marking attendance'); assert.equal('requestId' in result.body, false);
      assert.equal(await Attendance.countDocuments(), 0);
    } finally { await mongoose.connection.db.command({ collMod: 'attendances', validator: {} }); }
  });
});
