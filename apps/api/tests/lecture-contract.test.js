import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import mongoose from 'mongoose';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../src/app.js';
import { Lecture, Attendance, QRSession } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';
import { operationResponses, operationRequests } from '../scripts/planner-contract.js';

const input = { lectureNumber: 'contract', lectureName: 'Physics', subject: 'Science', class: 'BSc', section: 'A', date: '2026-11-28', startTime: '09:00', endTime: '10:00' };
const routes = { createLecture: ['POST', '/api/lectures'], getTeacherLectures: ['GET', '/api/lectures'], getStudentLectures: ['GET', '/api/lectures/student'], getLecture: ['GET', '/api/lectures/'], updateLecture: ['PUT', '/api/lectures/'], deleteLecture: ['DELETE', '/api/lectures/'] };

describe('lecture transport contracts against real HTTP', { concurrency: false }, () => {
  const f = fixtures({ failpoints: true });
  const request = async (operation, { id = '', query = '', user = f.teacher, body, raw, headers = {}, privacy = true, url = f.url } = {}) => {
    const [method, path] = routes[operation], client = user && f.clients.get(user.id);
    const response = await fetch(url + path + id + query, { method,
      headers: { Origin: 'http://127.0.0.1:3000', 'Content-Type': 'application/json', ...(client ? { Cookie: client.cookie, 'X-CSRF-Token': client.csrf } : {}), ...headers },
      ...(raw !== undefined ? { body: raw } : body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json(), validate = operationResponses[operation]?.[response.status];
    assert.ok(validate, `${operation}: undocumented HTTP ${response.status}`);
    assert.equal(validate(result), true, JSON.stringify(validate.errors));
    assert.ok(response.headers.get('x-request-id'));
    if (privacy) { assert.equal(response.headers.get('cache-control'), 'no-store'); assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow'); }
    return { status: response.status, body: result, headers: response.headers };
  };
  for (const operation of Object.keys(routes)) test(`${operation} success has a canonical HTTP contract`, async () => {
    const lecture = await f.lecture();
    const result = await request(operation, { id: ['getLecture', 'updateLecture', 'deleteLecture'].includes(operation) ? lecture.id : '', user: operation === 'getStudentLectures' ? f.student : f.teacher, body: operation === 'createLecture' ? input : operation === 'updateLecture' ? { lectureName: 'Updated physics' } : undefined });
    assert.equal(result.status, operation === 'createLecture' ? 201 : 200);
  });

  test('raw create and derived reads are distinct closed DTOs with nullable QR fields', async () => {
    const created = await request('createLecture', { body: input });
    const raw = created.body.data.lecture;
    for (const key of ['lateStudents', 'attendedStudents', 'attendancePercentage', 'rosterCoverage', 'identityDay']) assert.equal(key in raw, false);
    const read = await request('getLecture', { id: raw._id });
    assert.equal(read.body.data.lecture.attendancePercentage, null);
    assert.equal(read.body.data.lecture.rosterCoverage, 'unknown');
    for (const key of ['activeQrSessionId', 'qrSessionStartTime', 'qrSessionEndTime']) assert.equal(read.body.data.lecture[key], null);
    for (const [operation, status, body] of [['createLecture', 201, created.body], ['getLecture', 200, read.body]]) {
      for (const key of ['roster', 'identityDay', 'password', 'credentialTag', 'arbitraryDatabaseField']) {
        const leak = structuredClone(body); leak.data.lecture[key] = 'private';
        assert.equal(operationResponses[operation][status](leak), false, key);
      }
    }
    const derivedOnCreate = structuredClone(created.body); derivedOnCreate.data.lecture.lateStudents = 0;
    assert.equal(operationResponses.createLecture[201](derivedOnCreate), false);
  });

  test('frozen counts, full filtered summary and pagination/sort preserve actual semantics', async () => {
    const frozen = await f.lecture({ rosterFrozenAt: new Date(), roster: [{ studentId: f.student._id }, { studentId: f.otherStudent._id }] });
    const zero = await f.lecture({ rosterFrozenAt: new Date(), roster: [] });
    const legacy = await f.lecture();
    await Attendance.create([f.student, f.otherStudent, f.foreignStudent].map((student, i) => ({ lectureId: frozen._id, studentId: student._id, studentName: student.name, studentEmployeeId: student.employeeId, lectureName: frozen.lectureName, class: frozen.class, section: frozen.section, teacherId: f.teacher._id, teacherName: f.teacher.name, status: i ? 'late' : 'present', qrSessionId: 'synthetic-session' })));
    const now = Date.now();
    await QRSession.create({ lectureId: frozen._id, sessionId: '11111111-1111-1111-1111-111111111111', currentToken: 'synthetic', qrData: 'synthetic', startTime: new Date(now), endTime: new Date(now + 60000) });
    const result = await request('getTeacherLectures', { query: '?sortBy=attendance&limit=1' });
    assert.equal(result.body.data.lectures[0]._id, frozen.id);
    assert.deepEqual(result.body.data.summary, { totalLectures: 3, activeSessions: 1 });
    assert.deepEqual(result.body.data.pagination, { current: 1, pages: 3, total: 3 });
    const counted = result.body.data.lectures[0];
    assert.deepEqual([counted.presentStudents, counted.lateStudents, counted.attendedStudents, counted.absentStudents, counted.attendancePercentage], [1, 1, 2, 0, 100]);
    assert.equal(counted.rosterFrozenAt !== undefined, true);
    assert.equal('roster' in counted, false);
    assert.equal((await request('getTeacherLectures', { query: '?sortBy=attendance&page=2&limit=1' })).body.data.lectures[0]._id, zero.id);
    assert.equal((await request('getTeacherLectures', { query: '?sortBy=attendance&page=3&limit=1' })).body.data.lectures[0]._id, legacy.id);
    const dates = await request('getTeacherLectures');
    assert.deepEqual(dates.body.data.lectures.map(row => row._id), [legacy.id, zero.id, frozen.id]);
    await Lecture.updateOne({ _id: zero._id }, { status: 'cancelled' });
    assert.equal((await request('getTeacherLectures', { query: '?sortBy=status&status=cancelled&class=BSc' })).body.data.summary.totalLectures, 1);
    assert.equal((await request('getTeacherLectures', { query: '?class=' })).body.data.pagination.total, 3);
  });

  test('native legacy null metadata and stored single-hour times survive read/update', async () => {
    const lecture = await f.lecture();
    await Lecture.collection.updateOne({ _id: lecture._id }, { $set: { rosterFrozenAt: null, totalStudents: null, absentStudents: null, startTime: '9:00', deletedAt: null, activeQrSessionId: null, attendanceRevision: null }, $unset: { __v: '', createdAt: '', updatedAt: '' } });
    const result = await request('getLecture', { id: lecture.id });
    const dto = result.body.data.lecture;
    for (const key of ['rosterFrozenAt', 'totalStudents', 'absentStudents', 'deletedAt', 'attendanceRevision']) assert.equal(dto[key], null);
    for (const key of ['__v', 'createdAt', 'updatedAt']) assert.equal(key in dto, false);
    assert.equal((await request('updateLecture', { id: lecture.id, body: { lectureName: 'Legacy physics' } })).body.data.lecture.startTime, '9:00');
    assert.equal((await request('getLecture', { id: lecture.id, user: f.student })).status, 200);
    assert.equal((await request('getStudentLectures', { user: f.student })).body.data.pagination.total, 0);
  });

  test('owner, foreign teacher, eligible current/frozen student and deleted boundaries', async () => {
    const lecture = await f.lecture();
    assert.equal((await request('getLecture', { id: lecture.id.toUpperCase() })).status, 200);
    assert.equal((await request('getLecture', { id: lecture.id, user: f.student })).status, 200);
    assert.equal((await request('getLecture', { id: lecture.id, user: f.foreignStudent })).status, 403);
    for (const operation of ['getLecture', 'updateLecture', 'deleteLecture']) assert.equal((await request(operation, { id: lecture.id, user: f.otherTeacher, body: operation === 'updateLecture' ? { subject: 'Math' } : undefined })).status, 403);
    for (const operation of ['createLecture', 'getTeacherLectures', 'updateLecture', 'deleteLecture']) assert.equal((await request(operation, { id: operation.endsWith('Lecture') && operation !== 'createLecture' ? lecture.id : '', user: f.student, body: operation === 'createLecture' ? input : operation === 'updateLecture' ? { subject: 'Math' } : undefined })).status, 403);
    assert.equal((await request('getStudentLectures')).status, 403);
    assert.equal((await request('getLecture', { id: lecture.id, user: null })).status, 401);
    assert.equal((await request('getLecture', { id: 'invalid' })).status, 400);
    assert.equal((await request('getLecture', { id: 'f'.repeat(24) })).status, 404);
    await Lecture.updateOne({ _id: lecture._id }, { rosterFrozenAt: new Date(), roster: [{ studentId: f.foreignStudent._id }] });
    assert.equal((await request('getLecture', { id: lecture.id, user: f.student })).status, 403);
    assert.equal((await request('getLecture', { id: lecture.id, user: f.foreignStudent })).status, 200);
    assert.equal((await request('getStudentLectures', { user: f.foreignStudent })).body.data.pagination.total, 1);
    await request('deleteLecture', { id: lecture.id });
    for (const operation of ['getLecture', 'updateLecture', 'deleteLecture']) assert.equal((await request(operation, { id: lecture.id, body: operation === 'updateLecture' ? { subject: 'Math' } : undefined })).status, 404);
    assert.equal((await request('getTeacherLectures')).body.data.pagination.total, 0);
    assert.equal((await request('getStudentLectures', { user: f.foreignStudent })).body.data.pagination.total, 0);
  });

  test('strict scalar filter allowlists and India day boundaries', async () => {
    const before = await f.lecture({ date: new Date('2026-11-27T18:29:59.999Z') });
    const inside = await f.lecture({ date: new Date('2026-11-27T18:30:00Z') });
    await f.lecture({ date: new Date('2026-11-28T18:30:00Z') });
    assert.notEqual(before.id, inside.id);
    assert.deepEqual((await request('getStudentLectures', { user: f.student, query: '?date=2026-11-28' })).body.data.lectures.map(row => row._id), [inside.id]);
    for (const query of ['?page=01', '?page=0', '?page=100001', '?limit=101', '?limit=1&limit=2', '?class[x]=BSc', '?sortBy=unknown', '?status=unknown', '?date=2026-11-28']) assert.equal((await request('getTeacherLectures', { query })).status, 400, query);
    for (const query of ['?status=active', '?class=BSc', '?sortBy=date', '?date=2026-02-30', '?date=2026-11-28&date=2026-11-29', '?page[]=1']) assert.equal((await request('getStudentLectures', { user: f.student, query })).status, 400, query);
    const empty = await request('getTeacherLectures', { query: '?page=100000&limit=100' });
    assert.deepEqual(empty.body.data.lectures, []);
    assert.equal(empty.body.data.pagination.total, 3);
  });

  test('editable request schemas preserve padded and urlencoded bodies; runtime enforces UTF16/calendar/range', async () => {
    const padded = { ...input, lectureName: '  Physics  ', lectureNumber: '  padded  ' };
    for (const media of ['application/json', 'application/x-www-form-urlencoded']) {
      assert.equal(operationRequests.createLecture[media](padded), true);
      const result = await request('createLecture', { raw: media === 'application/json' ? JSON.stringify(padded) : new URLSearchParams({ ...padded, lectureNumber: 'urlencoded' }).toString(), headers: { 'Content-Type': media } });
      assert.equal(result.status, 201); assert.equal(result.body.data.lecture.lectureName, 'Physics');
    }
    const lecture = await f.lecture();
    for (const body of [{}, { status: 'active' }, { identityDay: '2026-11-28' }, { roster: [] }, { lectureName: null }, { lectureName: ['Physics'] }, { date: '2026-02-30' }, { startTime: '9:00' }, { startTime: '10:00' }, { lectureName: '😀'.repeat(51) }, { lectureName: '  ab  ' }]) assert.equal((await request('updateLecture', { id: lecture.id, body })).status, 400);
    for (const body of [{ ...input, endTime: '08:59' }, { ...input, date: '2026-02-30' }, { ...input, lectureNumber: 'x'.repeat(51) }, { ...input, unknown: 'value' }]) assert.equal((await request('createLecture', { body })).status, 400);
    assert.equal(operationRequests.updateLecture['application/json']({}), false);
    assert.equal(operationRequests.updateLecture['application/json']({ lectureName: 'Updated' }), true);
  });

  test('duplicates, state guards and update/delete compare-and-set conflicts retain 400/409', async t => {
    const created = await request('createLecture', { body: input });
    assert.equal((await request('createLecture', { body: input })).status, 400);
    const second = await f.lecture();
    assert.equal((await request('updateLecture', { id: second.id, body: { lectureNumber: input.lectureNumber, subject: 'Unrelated' } })).status, 400);
    for (const status of ['active', 'completed']) {
      await Lecture.updateOne({ _id: second._id }, { status });
      assert.equal((await request('updateLecture', { id: second.id, body: { subject: 'Math' } })).status, 400);
      if (status === 'active') assert.equal((await request('deleteLecture', { id: second.id })).status, 400);
    }
    await request('deleteLecture', { id: created.body.data.lecture._id });
    assert.equal((await request('createLecture', { body: input })).status, 400);
    await Lecture.updateOne({ _id: second._id }, { status: 'scheduled' });
    t.mock.method(Lecture, 'findOneAndUpdate', async () => null);
    assert.equal((await request('updateLecture', { id: second.id, body: { subject: 'Math' } })).status, 409);
    assert.equal((await request('deleteLecture', { id: second.id })).status, 409);
  });

  test('CSRF precedes parser/auth; malformed/oversized input and CORS retain shared failures', async () => {
    assert.equal((await request('createLecture', { user: null, raw: '{' })).body.code, 'CSRF_INVALID');
    assert.equal((await request('createLecture', { raw: '{' })).status, 400);
    assert.equal((await request('createLecture', { raw: JSON.stringify({ value: 'x'.repeat(65536) }) })).status, 413);
    assert.equal((await request('createLecture', { body: input, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    const cors = await request('getTeacherLectures', { headers: { Origin: 'https://disallowed.example' }, privacy: false });
    assert.equal(cors.status, 403); assert.equal(cors.headers.get('cache-control'), null); assert.equal('requestId' in cors.body, false);
  });

  test('read/write quota, readiness/counter/authority failures and controller requestId variants', async t => {
    t.mock.method(console, 'error', () => {});
    await request('getTeacherLectures'); await request('createLecture', { body: input });
    await mongoose.connection.collection('requestcounters').updateMany({}, { $set: { count: 2000 } });
    for (const operation of ['getTeacherLectures', 'createLecture']) { const result = await request(operation, { body: operation === 'createLecture' ? input : undefined }); assert.equal(result.status, 429); assert.match(result.headers.get('retry-after'), /^[1-9][0-9]*$/); }
    await mongoose.connection.collection('requestcounters').deleteMany({});
    f.app.locals.draining = true;
    try { const result = await request('getTeacherLectures'); assert.equal(result.status, 503); assert.equal(result.headers.get('retry-after'), '1'); } finally { f.app.locals.draining = false; }
    await mongoose.connection.db.command({ collMod: 'requestcounters', validator: { count: { $lt: 0 } }, validationLevel: 'strict' });
    try { const result = await request('getTeacherLectures'); assert.equal(result.status, 503); assert.equal(result.headers.get('retry-after'), '1'); } finally { await mongoose.connection.db.command({ collMod: 'requestcounters', validator: {} }); }
    const admin = mongoose.connection.getClient().db('admin');
    await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['find'], errorCode: 2 } });
    try { const result = await request('getTeacherLectures'); assert.equal(result.status, 503); assert.equal(result.headers.get('retry-after'), null); } finally { await admin.command({ configureFailPoint: 'failCommand', mode: 'off' }); }
    const lecture = await f.lecture();
    const findById = t.mock.method(Lecture, 'findById', () => { throw new Error('synthetic storage failure'); });
    const detail = await request('getLecture', { id: lecture.id });
    assert.equal(detail.status, 500); assert.equal(detail.body.requestId, detail.headers.get('x-request-id'));
    findById.mock.restore();
    t.mock.method(Lecture, 'find', () => { throw new Error('synthetic storage failure'); });
    const list = await request('getTeacherLectures'); assert.equal(list.status, 500); assert.equal('requestId' in list.body, false);
  });

  test('global response budget returns matching request ID', async t => {
    t.mock.method(console, 'error', () => {});
    const server = createApp({ API_REQUEST_TIMEOUT_MS: '100' }).listen(0, '127.0.0.1'); await once(server, 'listening');
    const admin = mongoose.connection.getClient().db('admin');
    try {
      await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['find'], blockConnection: true, blockTimeMS: 350 } });
      const result = await request('getTeacherLectures', { url: `http://127.0.0.1:${server.address().port}` });
      assert.equal(result.status, 504); assert.equal(result.body.requestId, result.headers.get('x-request-id')); await delay(400);
    } finally { await admin.command({ configureFailPoint: 'failCommand', mode: 'off' }); await new Promise(resolve => server.close(resolve)); }
  });
});
