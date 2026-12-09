import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { User, Lecture, Attendance } from '../src/models/index.js';
import { withAttendanceCounts } from '../src/utils/lectureAttendance.js';
import { fixtures } from './helpers/fixture.js';

describe('student lecture collection', { concurrency: false }, () => {
  const f = fixtures();
  const get = query => f.request('/api/lectures/student' + (query || ''), { user: f.student });

  test('date-only filters select the complete Asia/Kolkata day before paging and counting', async () => {
    for (const date of ['2026-11-27T18:29:59Z', '2026-11-27T18:30:00Z', '2026-11-28T18:29:59Z', '2026-11-28T18:30:00Z']) {
      await f.lecture({ date: new Date(date) });
    }
    const first = await get('?date=2026-11-28&limit=1');
    const second = await get('?date=2026-11-28&limit=1&page=2');
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.data.pagination, { current: 1, pages: 2, total: 2 });
    assert.notEqual(first.body.data.lectures[0]._id, second.body.data.lectures[0]._id);
    assert.equal(first.body.data.lectures[0].date, '2026-11-28T18:29:59.000Z');
  });

  test('frozen eligibility survives a class move and excludes later joiners, deleted and foreign lectures', async () => {
    const frozen = await f.lecture({ rosterFrozenAt: new Date(), roster: [{ studentId: f.student._id, name: f.student.name }] });
    await f.lecture({ rosterFrozenAt: new Date(), roster: [{ studentId: f.otherStudent._id }] });
    await f.lecture({ deletedAt: new Date() });
    await f.lecture({ section: 'B' });
    await User.updateOne({ _id: f.student._id }, { section: 'C' });
    // The fixture uses durable sessions, so the next request rereads membership.
    try {
      const response = await get();
      assert.equal(response.body.data.pagination.total, 1);
      assert.equal(response.body.data.lectures[0]._id, frozen.id);
      assert.equal('roster' in response.body.data.lectures[0], false);
    } finally { await User.updateOne({ _id: f.student._id }, { section: 'A' }); }
    assert.equal((await f.request('/api/lectures/student')).status, 403);
  });

  test('pagination is bounded, scalar filters are validated and tied rows have stable order', async () => {
    for (let i = 0; i < 3; i++) await f.lecture();
    for (const query of ['page=0', 'page=1.5', 'limit=101', 'limit=0', 'date=2026-02-30', 'date=bad',
      'date=2026-11-28&date=2026-11-29', 'class=BSc', 'date[$gt]=2026-11-28', 'limit=1&limit=2']) {
      assert.equal((await get('?' + query)).status, 400, query);
    }
    const ids = [];
    for (const page of [1, 2, 3]) ids.push((await get(`?page=${page}&limit=1`)).body.data.lectures[0]._id);
    assert.equal(new Set(ids).size, 3);
    assert.deepEqual(ids, [...ids].sort().reverse());
  });

  test('missing student cohort fields never broaden the legacy fallback', async () => {
    const frozen = await f.lecture({ rosterFrozenAt: new Date(), roster: [{ studentId: f.student._id }] });
    const malformed = await f.lecture();
    await Lecture.collection.updateOne({ _id: malformed._id }, { $unset: { class: '', section: '' } });
    await User.updateOne({ _id: f.student._id }, { $unset: { class: '', section: '' } });
    try {
      const response = await get();
      assert.equal(response.body.data.pagination.total, 1);
      assert.equal(response.body.data.lectures[0]._id, frozen.id);
    } finally { await User.updateOne({ _id: f.student._id }, { class: 'BSc', section: 'A' }); }
  });

  test('projected plain lecture pages preserve hydrated DTOs, legacy defaults and frozen attendance scope', async t => {
    const now = Date.now();
    t.mock.method(Lecture.schema.path('date'), 'defaultValue', () => now);
    const legacy = await f.lecture();
    await Lecture.collection.updateOne({ _id: legacy._id }, { $unset: {
      qrSessionActive: '', qrSessionStartTime: '', qrSessionEndTime: '', totalStudents: '', absentStudents: '', date: '', identityDay: '',
    }, $set: { presentStudents: null, attendanceRevision: null } });
    const frozen = await f.lecture({ status: 'completed', rosterFrozenAt: new Date(), roster:
      [f.student, f.otherStudent].map(user => ({ studentId: user._id, name: user.name, employeeId: user.employeeId, email: user.email })) });
    await Lecture.collection.updateOne({ _id: frozen._id }, { $set: {
      'roster.1.studentId': f.otherStudent._id.toString(), date: frozen.date.toISOString(), totalStudents: '2', attendanceRevision: '4',
    } });
    await f.lecture({ status: 'completed', rosterFrozenAt: new Date(), roster: [] });
    for (const [user, status] of [[f.student, 'present'], [f.otherStudent, 'late'], [f.foreignStudent, 'present']]) {
      await Attendance.create({ studentId: user._id, studentName: user.name, studentEmployeeId: user.employeeId,
        lectureId: frozen._id, lectureName: frozen.lectureName, class: frozen.class, section: frozen.section,
        teacherId: frozen.teacherId, teacherName: frozen.teacherName, qrSessionId: 'synthetic', status });
    }
    const hydrated = await Lecture.find().sort({ _id: 1 });
    const projected = await Lecture.find().sort({ _id: 1 }).select('-roster.name -roster.employeeId -roster.email').lean();
    const expected = await withAttendanceCounts(hydrated);
    const actual = await withAttendanceCounts(projected);
    assert.deepEqual(actual, expected);
    assert.equal(actual.find(row => row._id.equals(frozen._id)).attendedStudents, 2);
    const old = actual.find(row => row._id.equals(legacy._id));
    assert.deepEqual([old.qrSessionActive, old.totalStudents, old.absentStudents, old.attendanceRevision], [false, 0, 0, null]);
    assert.ok(actual.every(row => !('roster' in row) && !('identityDay' in row)));
    const response = await get();
    assert.equal(response.status, 200);
    const eligible = await withAttendanceCounts(await Lecture.find({ _id: { $in: [legacy._id, frozen._id] } })
      .sort({ date: -1, startTime: -1, _id: -1 }));
    assert.deepEqual(response.body.data.lectures, JSON.parse(JSON.stringify(eligible)));
  });
});
