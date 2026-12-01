import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import { Attendance, User } from '../src/models/index.js';
import { createApp } from '../src/app.js';
import { fixtures } from './helpers/fixture.js';
import { operationResponses } from '../scripts/planner-contract.js';

describe('attendance report wire contracts against real HTTP', { concurrency: false }, () => {
  const f = fixtures({ overrides: true, failpoints: true });
  const request = async (operation, path, { user = f.teacher, headers = {}, privacy = true, url = f.url } = {}) => {
    const response = await fetch(url + path, { headers: { ...(user ? { Cookie: f.clients.get(user.id).cookie } : {}), ...headers } });
    const body = await response.json();
    const validate = operationResponses[operation]?.[response.status];
    assert.ok(validate, `${operation}: undocumented HTTP ${response.status}`);
    assert.equal(validate(body), true, JSON.stringify(validate.errors));
    assert.ok(response.headers.get('x-request-id'));
    if (privacy) {
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    }
    return { response, body };
  };
  const roster = users => users.map(user => ({ studentId: user._id, name: user.name, employeeId: user.employeeId, email: user.email }));
  const lecture = (changes = {}) => f.lecture({ status: 'completed', rosterFrozenAt: new Date(), roster: roster([f.student, f.otherStudent]), ...changes });
  const record = (l, user = f.student, status = 'present', changes = {}) => Attendance.create({
    studentId: user._id, studentName: user.name, studentEmployeeId: user.employeeId,
    lectureId: l._id, lectureName: l.lectureName, class: l.class, section: l.section,
    teacherId: l.teacherId, teacherName: l.teacherName, qrSessionId: randomUUID(), status,
    ipAddress: '192.0.2.10', userAgent: 'synthetic-private-device', qrKeyId: 'synthetic-private-key', ...changes });
  const student = query => request('getStudentAttendance', '/api/attendance/student' + (query || ''), { user: f.student });
  const report = query => request('getAttendanceReport', '/api/attendance/report' + (query || ''));
  const ownerRoster = (l, options) => request('getLectureAttendance', `/api/attendance/lecture/${l.id}`, options);
  const rejectExtra = (operation, body, select, keys) => {
    for (const key of keys) {
      const changed = structuredClone(body);
      select(changed)[key] = 'synthetic-private';
      assert.equal(operationResponses[operation][200](changed), false, key);
    }
  };
  test('signed-in student history is a documented response', async () => {
    assert.equal((await request('getStudentAttendance', '/api/attendance/student', { user: f.student })).response.status, 200);
  });
  test('teacher scoped student history is a documented response', async () => {
    assert.equal((await request('getTeacherStudentAttendance', `/api/attendance/student/${f.student.id}`)).response.status, 200);
  });
  test('owner lecture roster is a documented response', async () => {
    const lecture = await f.lecture({ status: 'completed', rosterFrozenAt: new Date(), roster: [] });
    assert.equal((await request('getLectureAttendance', `/api/attendance/lecture/${lecture.id}`)).response.status, 200);
  });
  test('teacher aggregate report is a documented response', async () => {
    assert.equal((await request('getAttendanceReport', '/api/attendance/report')).response.status, 200);
  });
  test('student completed frozen denominator differs from all-status history and survives deletion/cohort moves', async () => {
    const lessons = await Promise.all(Array.from({ length: 4 }, () => lecture()));
    await record(lessons[0]); await record(lessons[1], f.student, 'late'); await record(lessons[2], f.student, 'absent');
    await record(await lecture({ status: 'scheduled' })); await record(await lecture({ status: 'cancelled' }));
    await lessons[0].updateOne({ deletedAt: new Date() });
    await User.updateOne({ _id: f.student._id }, { section: 'B' });
    try {
      const { body } = await student('?limit=1');
      assert.deepEqual(body.data.statistics, { totalClasses: 4, presentClasses: 1, lateClasses: 1, attendedClasses: 2, absentClasses: 2, attendancePercentage: 50 });
      assert.equal(body.data.pagination.total, 5); assert.equal(body.data.attendance.length, 1);
      assert.equal(typeof body.data.attendance[0].lectureId, 'object');
      rejectExtra('getStudentAttendance', body, b => b.data.attendance[0], ['ipAddress', 'userAgent', 'qrSessionId', 'qrKeyId', 'lastCorrectedBy', 'acceptedAt', 'revision']);
      rejectExtra('getStudentAttendance', body, b => b.data.attendance[0].lectureId, ['roster', 'activeQrSessionId', 'identityDay']);
    } finally { await User.updateOne({ _id: f.student._id }, { section: 'A' }); }
  });

  test('literal subject, exact cohort and IST day filters apply before paging and unknown keys are ignored', async () => {
    for (const date of ['2026-11-27T18:29:59Z', '2026-11-27T18:30:00Z', '2026-11-28T18:29:59Z', '2026-11-28T18:30:00Z']) {
      await record(await lecture({ date: new Date(date), subject: 'Math.*' }));
    }
    await record(await lecture({ subject: 'Mathematics' }));
    const query = '?startDate=2026-11-28&endDate=2026-11-28&subject=math.%2A&class=BSc&section=A&limit=1&unused=ignored';
    const first = await student(query), second = await student(query + '&page=2');
    assert.equal(first.body.data.statistics.totalClasses, 2); assert.equal(first.body.data.pagination.total, 2);
    assert.notEqual(first.body.data.attendance[0]._id, second.body.data.attendance[0]._id);
    assert.equal((await student('?subject=%20Math.%2A%20')).body.data.pagination.total, 0);
    assert.equal((await student('?class=bsc')).body.data.pagination.total, 0);
    assert.equal((await student('?page=100000&limit=100&subject=&unknown=bad&startDate=2020-01-01')).response.status, 200);
    assert.equal((await student('?startDate=2024-01-01&endDate=2025-01-01')).response.status, 200);
  });

  test('report scalar/range validation rejects invalid values without validating ignored roster queries', async () => {
    for (const query of ['?page=0', '?page=01', '?page=%2B1', '?page=100001', '?limit=101', '?page=1.5', '?page=1&page=2', '?limit=',
      '?startDate=2026-02-30', '?startDate=2026-11-29&endDate=2026-11-28', '?startDate=2024-01-01&endDate=2025-01-02',
      '?subject=a&subject=b', '?subject=' + 'x'.repeat(101), '?subject=' + encodeURIComponent('😀'.repeat(51))]) {
      assert.equal((await student(query)).response.status, 400, query);
      assert.equal((await report(query)).response.status, 400, query);
    }
    for (const [operation, path] of [['getTeacherStudentAttendance', '/api/attendance/student/not-an-id'], ['getLectureAttendance', '/api/attendance/lecture/not-an-id']]) {
      assert.equal((await request(operation, path)).response.status, 400);
    }
    const l = await lecture();
    assert.equal((await ownerRoster({ id: l.id + '?page=invalid&subject=a&subject=b' })).response.status, 200);
  });

  test('teacher history scopes by owner and permits other cohort and missing targets with 200', async () => {
    await record(await lecture());
    await record(await lecture({ teacherId: f.otherTeacher._id }));
    await record(await lecture(), f.foreignStudent, 'late');
    const own = await request('getTeacherStudentAttendance', `/api/attendance/student/${f.student.id}`);
    assert.equal(own.body.data.pagination.total, 1); assert.equal(own.body.data.statistics.totalClasses, 2);
    assert.equal(own.body.data.statistics.attendedClasses, 1);
    assert.equal((await request('getTeacherStudentAttendance', `/api/attendance/student/${f.foreignStudent.id}`)).body.data.pagination.total, 1);
    const missing = await request('getTeacherStudentAttendance', `/api/attendance/student/${new mongoose.Types.ObjectId()}`);
    assert.equal(missing.response.status, 200); assert.equal(missing.body.data.pagination.total, 0);
    const teacherTarget = await request('getTeacherStudentAttendance', `/api/attendance/student/${f.otherTeacher.id}`);
    assert.equal(teacherTarget.response.status, 200);
  });

  test('native historical projections preserve omitted/null marks and orphan lecture strings', async () => {
    const l = await f.lecture({ status: 'completed' });
    const row = await record(l);
    await Attendance.collection.updateOne({ _id: row._id }, { $unset: { markedAt: '', markedBy: '', status: '', lastCorrectedAt: '' } });
    let result = await student();
    for (const key of ['markedAt', 'markedBy', 'status', 'lastCorrectedAt']) assert.equal(key in result.body.data.attendance[0], false, key);
    assert.equal(result.body.data.coverage.legacyRecords, 1); assert.equal(result.body.data.coverage.legacyCohortLectures, 1);
    await Attendance.collection.updateOne({ _id: row._id }, { $set: { status: null, markedAt: null, markedBy: null, lastCorrectedAt: null } });
    await l.deleteOne();
    result = await student();
    assert.equal(result.body.data.attendance[0].lectureId, l.id); assert.equal(result.body.data.attendance[0].markedAt, null);
    assert.equal(result.body.data.attendance[0].status, null);
    assert.equal(result.body.data.coverage.orphanRecords, 1); assert.equal(result.body.data.coverage.hasUnknownHistory, true);
  });

  test('teacher aggregate has weighted full-scope opportunities, deleted/unknown coverage and closed rows', async () => {
    await record(await lecture({ deletedAt: new Date() }));
    await lecture({ roster: roster([f.student]) });
    await record(await f.lecture({ status: 'completed' }));
    await record(await lecture({ teacherId: f.otherTeacher._id })); await lecture({ status: 'cancelled' });
    const { body } = await report('?limit=1');
    assert.deepEqual(body.data.summary, { totalLectures: 3, totalStudents: 2, totalOpportunities: 3, attended: 1, coveredLectures: 2, averageAttendance: 33 });
    assert.equal(body.data.coverage.unknownRosterLectures, 1); assert.equal(body.data.pagination.total, 3); assert.equal(body.data.report.length, 1);
    const all = await report();
    const unknown = all.body.data.report.find(row => row.coverage === 'unknown_roster');
    assert.deepEqual(unknown.attendance, { present: 1, late: 0, total: null, absent: null, percentage: null });
    assert.ok(all.body.data.report.some(row => row.lecture.deletedAt));
    rejectExtra('getAttendanceReport', body, b => b.data.report[0].lecture, ['roster', 'activeQrSessionId', 'identityDay', 'teacherId']);
    rejectExtra('getAttendanceReport', body, b => b.data.report[0], ['records', 'qrKeyId', 'ipAddress']);
  });

  test('empty report average is zero; all unknown is null; half percentages round upward', async () => {
    assert.equal((await report()).body.data.summary.averageAttendance, 0);
    await f.lecture({ status: 'completed' });
    assert.equal((await report()).body.data.summary.averageAttendance, null);
    const entries = roster([f.student, f.otherStudent]);
    for (let i = 0; i < 6; i++) entries.push({ studentId: new mongoose.Types.ObjectId() });
    await record(await lecture({ roster: entries }));
    const result = await report();
    assert.equal(result.body.data.summary.averageAttendance, 13);
    assert.equal(result.body.data.report.find(row => row.coverage === 'frozen_roster').attendance.percentage, 13);
  });

  test('owner roster keeps frozen identity, late/missing rows, unexpected counts and review flags', async () => {
    const l = await lecture({ roster: [...roster([f.student, f.otherStudent]), { studentId: f.foreignStudent._id }] });
    const acceptedAt = new Date('2026-11-28T10:00:00Z');
    const row = await record(l, f.student, 'late', { acceptedAt, writePreparedAt: new Date('2026-11-28T10:00:00.100Z'), createdAt: new Date('2026-11-28T10:00:03Z') });
    await record(l, { ...f.otherStudent.toObject(), _id: new mongoose.Types.ObjectId() });
    await mongoose.connection.collection('sessionevidences').insertOne({ _id: row.qrSessionId, lectureId: l._id, teacherId: f.teacher._id });
    const { body } = await ownerRoster(l);
    assert.deepEqual(body.data.statistics, { totalStudents: 3, presentCount: 0, lateCount: 1, attendedCount: 1, absentCount: 2, attendancePercentage: 33 });
    assert.deepEqual(body.data.coverage, { roster: 'frozen', unexpectedAttendanceRows: 1, boundaryReviewCount: 1 });
    assert.equal(body.data.features.attendanceOverridesEnabled, true);
    assert.equal(body.data.attendance[0].student.email, f.student.email); assert.equal(body.data.attendance[0].boundaryReview, 'needs_review');
    assert.deepEqual(body.data.attendance[2], { student: { id: f.foreignStudent.id }, status: 'absent', markedAt: null, markedBy: null, revision: null, lastCorrectedAt: null, boundaryReview: 'not_applicable' });
    rejectExtra('getLectureAttendance', body, b => b.data.attendance[0], ['ipAddress', 'userAgent', 'qrSessionId', 'qrKeyId', 'lastCorrectedBy', 'audit']);
    rejectExtra('getLectureAttendance', body, b => b.data.attendance[0].student, ['password', 'sessionVersion']);
    assert.equal((await ownerRoster(l, { user: f.otherTeacher })).response.status, 403);
    assert.equal((await ownerRoster({ id: new mongoose.Types.ObjectId().toString() })).response.status, 404);
  });

  test('legacy nullable identity and feature eligibility preserve each current state', async () => {
    const l = await lecture({ roster: [{ studentId: f.student._id, name: null, employeeId: null, email: null }] });
    assert.equal((await ownerRoster(l)).body.data.attendance[0].student.name, null);
    f.app.locals.features.attendanceOverrides = false;
    try { assert.equal((await ownerRoster(l)).body.data.features.attendanceOverridesEnabled, false); }
    finally { f.app.locals.features.attendanceOverrides = true; }
    for (const changes of [{ status: 'scheduled' }, { status: 'cancelled' }, { status: 'completed', deletedAt: new Date() }]) {
      await l.updateOne(changes); assert.equal((await ownerRoster(l)).body.data.features.attendanceOverridesEnabled, false);
    }
    const legacy = await f.lecture({ status: 'completed' }); await record(legacy);
    const result = await ownerRoster(legacy);
    assert.equal(result.body.data.statistics.totalStudents, null); assert.equal(result.body.data.attendance[0].student.email, null);
    assert.equal(result.body.data.features.attendanceOverridesEnabled, false);
  });

  test('boundary classifications expose review evidence without private session fields', async () => {
    const l = await lecture(); const acceptedAt = new Date('2026-11-28T10:00:00Z');
    const row = await record(l, f.student, 'present', { acceptedAt, writePreparedAt: new Date('2026-11-28T10:00:00.100Z'), createdAt: new Date('2026-11-28T10:00:00.200Z') });
    await record(l, f.otherStudent, 'late');
    await mongoose.connection.collection('sessionevidences').insertOne({ _id: row.qrSessionId, lectureId: l._id, teacherId: f.teacher._id });
    let result = await ownerRoster(l);
    assert.deepEqual(result.body.data.attendance.map(r => r.boundaryReview), ['clear', 'unavailable']);
    await Attendance.updateOne({ _id: row._id }, { source: 'TEACHER_OVERRIDE' });
    result = await ownerRoster(l); assert.equal(result.body.data.attendance[0].boundaryReview, 'not_applicable');
  });

  test('cookie authentication, role denial and early CORS retain actual envelopes', async () => {
    assert.equal((await request('getStudentAttendance', '/api/attendance/student', { user: null })).response.status, 401);
    assert.equal((await request('getStudentAttendance', '/api/attendance/student')).response.status, 403);
    assert.equal((await request('getAttendanceReport', '/api/attendance/report', { user: f.student })).response.status, 403);
    const denied = await request('getAttendanceReport', '/api/attendance/report', { headers: { Origin: 'https://disallowed.example' }, privacy: false });
    assert.equal(denied.response.status, 403); assert.equal(denied.response.headers.get('cache-control'), null); assert.equal(denied.response.headers.get('x-robots-tag'), null);
  });

  test('shared read quota, draining and unavailable counters retain cookies and retry headers', async t => {
    const now = Date.now(); t.mock.method(Date, 'now', () => now); await report();
    await mongoose.connection.collection('requestcounters').updateMany({}, { $set: { count: 180 } });
    const limited = await report(); assert.equal(limited.response.status, 429); assert.match(limited.response.headers.get('retry-after'), /^[1-9][0-9]*$/); assert.equal(limited.response.headers.get('set-cookie'), null);
    f.app.locals.draining = true;
    try { const unavailable = await report(); assert.equal(unavailable.response.status, 503); assert.equal(unavailable.response.headers.get('retry-after'), '1'); }
    finally { f.app.locals.draining = false; }
    t.mock.method(console, 'error', () => {});
    await mongoose.connection.db.command({ collMod: 'requestcounters', validator: { count: { $lt: 0 } }, validationLevel: 'strict' });
    try { const failed = await report(); assert.equal(failed.response.status, 503); assert.equal(failed.response.headers.get('retry-after'), '1'); assert.equal(failed.response.headers.get('set-cookie'), null); }
    finally { await mongoose.connection.db.command({ collMod: 'requestcounters', validator: {} }); }
  });

  test('session authority, controller storage and response budget retain distinct error shapes', async t => {
    t.mock.method(console, 'error', () => {});
    const admin = mongoose.connection.getClient().db('admin');
    await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['find'], errorCode: 2 } });
    const authority = await report(); assert.equal(authority.response.status, 503); assert.equal(authority.response.headers.get('retry-after'), null); assert.equal(authority.response.headers.get('set-cookie'), null);
    for (const [operation, path] of [['getStudentAttendance', '/api/attendance/student'], ['getAttendanceReport', '/api/attendance/report']]) {
      await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['aggregate'], errorCode: 2 } });
      const failed = await request(operation, path, { user: operation === 'getStudentAttendance' ? f.student : f.teacher });
      assert.equal(failed.response.status, 500); assert.equal('requestId' in failed.body, false);
    }
    const server = createApp({ API_REQUEST_TIMEOUT_MS: '100' }).listen(0, '127.0.0.1'); await once(server, 'listening');
    try {
      await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['aggregate'], blockConnection: true, blockTimeMS: 350 } });
      const expired = await request('getAttendanceReport', '/api/attendance/report', { url: `http://127.0.0.1:${server.address().port}` });
      assert.equal(expired.response.status, 504); assert.equal(expired.body.requestId, expired.response.headers.get('x-request-id'));
      await delay(400);
    } finally { await admin.command({ configureFailPoint: 'failCommand', mode: 'off' }); await new Promise(resolve => server.close(resolve)); }
  });

});
