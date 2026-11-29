import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { Attendance, QRSession } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';

describe('teacher lecture listing and dashboard counts', { concurrency: false }, () => {
  const f = fixtures();
  const roster = () => [f.student, f.otherStudent].map(user => ({ studentId: user._id,
    name: user.name, employeeId: user.employeeId, email: user.email }));
  const session = async (lecture, changes = {}) => QRSession.create({ lectureId: lecture._id, teacherId: lecture.teacherId,
    sessionId: randomUUID(), protocol: 'hmac-v1', keyId: 'fixture_a', startTime: new Date(Date.now() - 1000),
    endTime: new Date(Date.now() + 60000), isActive: true, ...changes });
  const record = (lecture, user, status) => Attendance.create({ lectureId: lecture._id, lectureName: lecture.lectureName,
    studentId: user._id, studentName: user.name, studentEmployeeId: user.employeeId, class: lecture.class,
    section: lecture.section, teacherId: lecture.teacherId, teacherName: lecture.teacherName, qrSessionId: randomUUID(), status });

  test('summary counts live owned sessions across pages and excludes expired, stopped, foreign and deleted sessions', async () => {
    for (let i = 0; i < 5; i++) await f.lecture({ date: new Date('2026-12-01') });
    const live = await f.lecture({ status: 'active' });
    const active = await session(live);
    await session(await f.lecture({ status: 'active' }), { endTime: new Date(Date.now() - 1) });
    await session(await f.lecture({ status: 'completed' }), { isActive: false });
    await session(await f.lecture({ deletedAt: new Date() }));
    await session(await f.lecture({ teacherId: f.otherTeacher._id }));
    const first = await f.request('/api/lectures?limit=5');
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.data.summary, { totalLectures: 8, activeSessions: 1 });
    assert.equal(first.body.data.lectures.length, 5);
    assert.ok(first.body.data.lectures.every(row => row._id !== live.id));
    const next = await f.request('/api/lectures?limit=5&page=2');
    const row = next.body.data.lectures.find(row => row._id === live.id);
    assert.equal(row.qrSessionActive, true);
    assert.equal(row.activeQrSessionId, active.sessionId);
    assert.deepEqual(next.body.data.summary, first.body.data.summary);
    assert.ok(next.body.data.lectures.filter(row => row._id !== live.id).every(row => !row.qrSessionActive));
    assert.equal((await f.request('/api/lectures', { user: f.student })).status, 403);
  });

  test('lecture cards derive present plus late from frozen eligible records without exposing roster identities', async () => {
    const lecture = await f.lecture({ status: 'completed', rosterFrozenAt: new Date(), roster: roster(), totalStudents: 99 });
    await record(lecture, f.student, 'present');
    await record(lecture, f.otherStudent, 'late');
    await record(lecture, f.foreignStudent, 'present');
    const response = await f.request('/api/lectures');
    const row = response.body.data.lectures[0];
    assert.equal(row.presentStudents, 1);
    assert.equal(row.lateStudents, 1);
    assert.equal(row.attendedStudents, 2);
    assert.equal(row.totalStudents, 2);
    assert.equal(row.attendancePercentage, 100);
    assert.equal(row.rosterCoverage, 'frozen');
    assert.equal('roster' in row, false);
    const legacy = await f.lecture();
    const unknown = (await f.request(`/api/lectures/${legacy._id}`)).body.data.lecture;
    assert.equal(unknown.attendancePercentage, null);
    assert.equal(unknown.rosterCoverage, 'unknown');
  });

  test('filters precede counts and pagination and stable status sorting does not repeat tied records', async () => {
    await f.lecture({ status: 'scheduled', class: 'Other' });
    const completed = await f.lecture({ status: 'completed' });
    await f.lecture({ status: 'completed' });
    await f.lecture({ status: 'active' });
    const filtered = await f.request('/api/lectures?status=completed&class=BSc&limit=1');
    assert.equal(filtered.body.data.pagination.total, 2);
    assert.equal(filtered.body.data.pagination.current, 1);
    assert.equal(filtered.body.data.summary.totalLectures, 2);
    const pages = [];
    for (const page of [1, 2, 3, 4]) {
      const response = await f.request(`/api/lectures?sortBy=status&limit=1&page=${page}`);
      pages.push(response.body.data.lectures[0]);
    }
    assert.deepEqual(pages.map(row => row.status), ['active', 'completed', 'completed', 'scheduled']);
    assert.equal(new Set(pages.map(row => row._id)).size, 4);
    assert.ok(pages.some(row => row._id === completed.id));
  });

  test('bounded pagination and allowlisted scalar filters reject malformed or unsupported values', async () => {
    for (const query of ['page=0', 'page=1.5', 'limit=101', 'limit=0', 'page=100001', 'limit=2&limit=3',
      'status=not-a-status', 'status[$ne]=completed', 'class=A&class=B', 'sortBy=$where', 'sortBy=attendance']) {
      assert.equal((await f.request(`/api/lectures?${query}`)).status, 400, query);
    }
    const empty = await f.request('/api/lectures');
    assert.deepEqual(empty.body.data.summary, { totalLectures: 0, activeSessions: 0 });
    assert.deepEqual(empty.body.data.pagination, { current: 1, pages: 0, total: 0 });
  });

  test('future starts and legacy sessions beyond the compatibility cap are not live', async () => {
    await session(await f.lecture(), { startTime: new Date(Date.now() + 10000) });
    const token = randomUUID();
    const legacy = await f.lecture();
    await session(legacy, { protocol: 'legacy-uuid-v1', startTime: new Date(Date.now() - 61000),
      currentToken: token, tokenGeneratedAt: new Date(), qrData: JSON.stringify({ token }) });
    const result = await f.request('/api/lectures');
    assert.equal(result.body.data.summary.activeSessions, 0);
    assert.ok(result.body.data.lectures.every(row => row.qrSessionActive === false && row.activeQrSessionId === null));
  });
});
