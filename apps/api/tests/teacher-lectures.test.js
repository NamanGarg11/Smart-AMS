import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import mongoose from 'mongoose';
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

  test('attendance sort ranks the full filtered collection before pagination and keeps unknown rosters last', async () => {
    const frozen = { status: 'completed', rosterFrozenAt: new Date(), roster: roster() };
    const unknown = await f.lecture({ status: 'completed', date: new Date('2026-12-10') });
    const zero = await f.lecture({ ...frozen, date: new Date('2026-12-09') });
    await record(zero, f.student, 'absent');
    const empty = await f.lecture({ ...frozen, roster: [], date: new Date('2026-12-08') });
    const half = await f.lecture({ ...frozen, date: new Date('2026-12-07') });
    const corrected = await record(half, f.student, 'present');
    await Attendance.updateOne({ _id: corrected._id }, { status: 'absent', markedBy: 'TEACHER' });
    await record(half, f.otherStudent, 'late');
    await record(half, f.foreignStudent, 'present');
    const live = await session(half);
    const full = await f.lecture({ ...frozen, date: new Date('2026-12-01') });
    await record(full, f.student, 'present');
    await record(full, f.otherStudent, 'late');
    for (const changes of [{ teacherId: f.otherTeacher._id }, { deletedAt: new Date() },
      { class: 'Other' }, { status: 'active' }]) {
      const excluded = await f.lecture({ ...frozen, ...changes });
      await record(excluded, f.student, 'present');
      await record(excluded, f.otherStudent, 'present');
    }
    const rows = [];
    for (const page of [1, 2, 3]) {
      const response = await f.request(`/api/lectures?sortBy=attendance&status=completed&class=BSc&limit=2&page=${page}`);
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.data.pagination, { current: page, pages: 3, total: 5 });
      assert.deepEqual(response.body.data.summary, { totalLectures: 5, activeSessions: 1 });
      rows.push(...response.body.data.lectures);
    }
    assert.deepEqual(rows.map(row => row._id), [full.id, half.id, zero.id, empty.id, unknown.id]);
    assert.deepEqual(rows.map(row => row.attendancePercentage), [100, 50, 0, 0, null]);
    assert.equal(rows[1].activeQrSessionId, live.sessionId);
    assert.equal(rows[1].presentStudents, 0);
    assert.equal(rows[1].lateStudents, 1);
    assert.ok(rows.every(row => !('roster' in row)));
    const serialized = JSON.stringify(rows);
    for (const user of [f.student, f.otherStudent, f.foreignStudent]) {
      assert.equal(serialized.includes(user.id), false);
      assert.equal(serialized.includes(user.email), false);
    }
    const beyond = await f.request('/api/lectures?sortBy=attendance&status=completed&class=BSc&limit=2&page=4');
    assert.deepEqual(beyond.body.data.lectures, []);
  });

  test('attendance sort uses half-up displayed percentages then descending date, start time and ID ties', async () => {
    const frozen = { status: 'completed', rosterFrozenAt: new Date() };
    const eligible = size => [...roster(), ...Array.from({ length: size - 2 }, () => ({ studentId: new mongoose.Types.ObjectId() }))];
    // 2/15 rounds to 13; 1/8 is exactly 12.5 and must also display/sort as 13.
    const exact = await f.lecture({ ...frozen, roster: eligible(15) });
    await record(exact, f.student, 'present');
    await record(exact, f.otherStudent, 'late');
    // A legacy incomplete roster row still occupies a denominator slot in the DTO.
    const tied = await f.lecture({ ...frozen, roster: [...eligible(7), {}] });
    const laterTime = await f.lecture({ ...frozen, roster: eligible(8), startTime: '09:30' });
    const laterDay = await f.lecture({ ...frozen, roster: eligible(8), date: new Date('2026-11-29') });
    for (const lecture of [tied, laterTime, laterDay]) await record(lecture, f.student, 'present');
    const ids = [];
    for (const page of [1, 2, 3, 4]) {
      const response = await f.request(`/api/lectures?sortBy=attendance&limit=1&page=${page}`);
      assert.equal(response.status, 200);
      assert.equal(response.body.data.lectures[0].attendancePercentage, 13);
      ids.push(response.body.data.lectures[0]._id);
    }
    assert.deepEqual(ids, [laterDay.id, laterTime.id, tied.id, exact.id]);
  });

  test('bounded pagination and allowlisted scalar filters reject malformed or unsupported values', async () => {
    for (const query of ['page=0', 'page=1.5', 'limit=101', 'limit=0', 'page=100001', 'limit=2&limit=3',
      'status=not-a-status', 'status[$ne]=completed', 'class=A&class=B', 'sortBy=$where', 'sortBy=attendance&sortBy=date', 'sortBy[order]=attendance']) {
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
