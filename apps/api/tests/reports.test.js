import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import mongoose from 'mongoose';
import { Attendance, User } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';
import { auditBoundaries } from '../scripts/audit-boundaries.js';
import { migrateIndexes } from '../scripts/migrate-indexes.js';

describe('roster-backed reports', { concurrency: false }, () => {
  const f = fixtures();
  const roster = users => users.map(user => ({ studentId: user._id, name: user.name, employeeId: user.employeeId, email: user.email }));
  const lecture = (changes = {}) => f.lecture({ status: 'completed', rosterFrozenAt: new Date(),
    roster: roster([f.student, f.otherStudent]), ...changes });
  const record = (l, user = f.student, status = 'present', changes = {}) => Attendance.create({
    studentId: user._id, studentName: user.name, studentEmployeeId: user.employeeId,
    lectureId: l._id, lectureName: l.lectureName, class: l.class, section: l.section,
    teacherId: l.teacherId, teacherName: l.teacherName, qrSessionId: randomUUID(), status, ...changes });
  const studentHistory = query => f.request(`/api/attendance/student${query || ''}`, { user: f.student });

  test('student denominator includes missing attendance and counts late across all completed eligible lectures', async () => {
    const lessons = await Promise.all(Array.from({ length: 4 }, () => lecture()));
    await record(lessons[0]); await record(lessons[1], f.student, 'late'); await record(lessons[2], f.student, 'absent');
    await record(await lecture({ status: 'scheduled' }));
    await record(await lecture({ status: 'cancelled' }));
    const result = await studentHistory('?limit=1');
    assert.equal(result.status, 200);
    const stats = result.body.data.statistics;
    assert.equal(stats.totalClasses, 4);
    assert.equal(stats.presentClasses, 1);
    assert.equal(stats.lateClasses, 1);
    assert.equal(stats.attendedClasses, 2);
    assert.equal(stats.absentClasses, 2);
    assert.equal(stats.attendancePercentage, 50);
    assert.equal(result.body.data.attendance.length, 1);
  });

  test('subject filtering is literal, precedes pagination, and keeps full-scope totals/statistics', async () => {
    for (const subject of ['Math.*', 'Math.*', 'Mathematics']) await record(await lecture({ subject }));
    const first = await studentHistory('?subject=Math.%2A&limit=1&page=1');
    const second = await studentHistory('?subject=Math.%2A&limit=1&page=2');
    assert.equal(first.body.data.pagination.total, 2);
    assert.equal(first.body.data.pagination.pages, 2);
    assert.equal(first.body.data.statistics.totalClasses, 2);
    assert.notEqual(first.body.data.attendance[0]._id, second.body.data.attendance[0]._id);
  });

  test('date-only filters use inclusive Asia/Kolkata calendar days', async () => {
    for (const date of ['2026-11-27T18:29:59Z', '2026-11-27T18:30:00Z', '2026-11-28T18:29:59Z', '2026-11-28T18:30:00Z']) {
      await record(await lecture({ date: new Date(date) }));
    }
    const result = await studentHistory('?startDate=2026-11-28&endDate=2026-11-28');
    assert.equal(result.body.data.statistics.totalClasses, 2);
    assert.equal(result.body.data.pagination.total, 2);
  });

  test('teacher student-history access is restricted to the teachers own lectures', async () => {
    await record(await lecture());
    const result = await f.request(`/api/attendance/student/${f.student._id}`, { user: f.otherTeacher });
    assert.equal(result.status, 200);
    assert.equal(result.body.data.attendance.length, 0);
    assert.equal(result.body.data.statistics.totalClasses, 0);
  });

  test('frozen roster remains authoritative after a class move and preserves deleted completed lectures', async () => {
    await record(await lecture({ deletedAt: new Date() }));
    await User.updateOne({ _id: f.student._id }, { section: 'B' });
    try {
      const result = await studentHistory();
      assert.equal(result.body.data.statistics.totalClasses, 1);
      assert.equal(result.body.data.statistics.attendancePercentage, 100);
      assert.equal(result.body.data.attendance.length, 1);
    } finally { await User.updateOne({ _id: f.student._id }, { section: 'A' }); }
  });

  test('teacher roster uses snapshots, includes absent students and counts late as attended', async () => {
    const l = await lecture({ roster: roster([f.student, f.otherStudent, f.foreignStudent]) });
    await record(l); await record(l, f.otherStudent, 'late');
    const original = await User.collection.findOne({ _id: f.otherStudent._id });
    await User.deleteOne({ _id: f.otherStudent._id });
    try {
      const result = await f.request(`/api/attendance/lecture/${l._id}`);
      assert.equal(result.status, 200);
      assert.equal(result.body.data.statistics.totalStudents, 3);
      assert.equal(result.body.data.statistics.lateCount, 1);
      assert.equal(result.body.data.statistics.absentCount, 1);
      assert.equal(result.body.data.statistics.attendancePercentage, 67);
      assert.ok(result.body.data.attendance.some(row => row.student.name === 'Other Student'));
      assert.equal((await f.request(`/api/attendance/lecture/${l._id}`, { user: f.otherTeacher })).status, 403);
    } finally { await User.collection.insertOne(original); }
  });

  test('legacy roster gaps and orphan history are preserved without invented denominators', async () => {
    const legacy = await f.lecture({ status: 'completed' });
    await record(legacy);
    const teacher = await f.request('/api/attendance/report');
    assert.equal(teacher.body.data.report[0].attendance.total, null);
    assert.equal(teacher.body.data.report[0].attendance.percentage, null);
    const result = await studentHistory();
    assert.equal(result.body.data.statistics.totalClasses, 0);
    assert.equal(result.body.data.coverage.legacyRecords, 1);
    assert.equal(result.body.data.attendance.length, 1);
    await legacy.deleteOne();
    const orphan = await studentHistory();
    assert.equal(orphan.body.data.coverage.orphanRecords, 1);
    assert.equal(orphan.body.data.attendance.length, 1);
  });

  test('teacher report summaries cover all filtered pages and use roster opportunities', async () => {
    await record(await lecture());
    await lecture({ roster: roster([f.student]) });
    await record(await lecture({ teacherId: f.otherTeacher._id }));
    await lecture({ status: 'cancelled' });
    const result = await f.request('/api/attendance/report?limit=1');
    assert.equal(result.body.data.pagination.total, 2);
    assert.equal(result.body.data.report.length, 1);
    assert.equal(result.body.data.summary.totalLectures, 2);
    assert.equal(result.body.data.summary.totalStudents, 2);
    assert.equal(result.body.data.summary.totalOpportunities, 3);
    assert.equal(result.body.data.summary.averageAttendance, 33);
  });

  test('report input validation rejects invalid IDs, pagination and calendar ranges', async () => {
    for (const query of ['?page=0', '?limit=101', '?page=1.5', '?startDate=2026-02-30',
      '?startDate=2026-11-29&endDate=2026-11-28', '?subject=' + 'x'.repeat(101)]) {
      assert.equal((await studentHistory(query)).status, 400, query);
    }
    assert.equal((await f.request('/api/attendance/lecture/not-an-id')).status, 400);
    assert.equal((await f.request('/api/attendance/student/not-an-id')).status, 400);
  });

  test('owner roster flags ambiguous Stop boundaries without changing attendance status', async () => {
    const l = await lecture();
    const row = await record(l, f.student, 'present', { acceptedAt: new Date('2026-11-28T10:00:00Z'),
      createdAt: new Date('2026-11-28T10:00:03Z') });
    await mongoose.connection.collection('sessionevidences').insertOne({ _id: row.qrSessionId,
      lectureId: l._id, teacherId: f.teacher._id, endedAt: new Date('2026-11-28T10:00:00.500Z') });
    const result = await f.request(`/api/attendance/lecture/${l._id}`);
    assert.equal(result.body.data.attendance[0].boundaryReview, 'needs_review');
    assert.equal((await Attendance.findById(row._id)).status, 'present');
    const audit = await auditBoundaries(mongoose.connection.db);
    assert.equal(audit.needsReview, 1);
    assert.equal(audit.inspected, 1);
  });

  test('stale validation is rejected before a QR insert', async () => {
    const l = await lecture();
    await assert.rejects(record(l, f.student, 'present', { source: 'QR_SCAN', acceptedAt: new Date(Date.now() - 2500) }),
      error => error.code === 'QR_VALIDATION_STALE');
    assert.equal(await Attendance.countDocuments(), 0);
  });

  test('boundary audit flags delayed writes even when validation prepared promptly', async () => {
    const l = await lecture();
    const acceptedAt = new Date('2026-11-28T10:00:00Z');
    const row = await record(l, f.student, 'present', { acceptedAt,
      writePreparedAt: new Date('2026-11-28T10:00:00.100Z'), createdAt: new Date('2026-11-28T10:00:03Z') });
    await mongoose.connection.collection('sessionevidences').insertOne({ _id: row.qrSessionId,
      lectureId: l._id, teacherId: f.teacher._id });
    assert.equal((await auditBoundaries(mongoose.connection.db)).needsReview, 1);
    const result = await f.request(`/api/attendance/lecture/${l._id}`);
    assert.equal(result.body.data.attendance[0].boundaryReview, 'needs_review');
  });

  test('report percentages round half upward consistently', async () => {
    const entries = roster([f.student, f.otherStudent]);
    for (let i = 0; i < 6; i++) entries.push({ studentId: new mongoose.Types.ObjectId(), name: 'Historical Student', employeeId: `H${i}`, email: 'historical@example.com' });
    await record(await lecture({ roster: entries }));
    const result = await f.request('/api/attendance/report');
    assert.equal(result.body.data.report[0].attendance.percentage, 13);
    assert.equal(result.body.data.summary.averageAttendance, 13);
  });

  test('audited report indexes replace the frozen-roster collection scan', async () => {
    await lecture();
    const query = { status: 'completed', 'roster.studentId': f.student._id };
    const before = await mongoose.connection.collection('lectures').find(query).explain('executionStats');
    assert.match(JSON.stringify(before.queryPlanner.winningPlan), /COLLSCAN/);
    assert.equal((await migrateIndexes(mongoose.connection.db, { apply: true })).applied, true);
    const after = await mongoose.connection.collection('lectures').find(query).explain('executionStats');
    assert.match(JSON.stringify(after.queryPlanner.winningPlan), /IXSCAN/);
    assert.equal(after.executionStats.nReturned, 1);
  });

  test('planner uses authenticated full-scope counts and reflects current corrections', async () => {
    const lessons = await Promise.all(Array.from({ length: 4 }, () => lecture()));
    for (const l of lessons.slice(0, 3)) await record(l);
    const request = path => f.request(path, { user: f.student });
    let result = await request('/api/attendance/planner?targetPercent=75');
    assert.equal(result.status, 200);
    assert.equal(result.body.data.forecast.totalClasses, 4);
    assert.equal(result.body.data.forecast.maxAdditionalMisses, 0);
    await Attendance.updateOne({ lectureId: lessons[0]._id }, { status: 'absent', markedBy: 'TEACHER' });
    result = await request('/api/attendance/planner?targetPercent=75&remainingClasses=1&studentId=' + f.otherStudent._id);
    assert.equal(result.body.data.forecast.attendedClasses, 2);
    assert.equal(result.body.data.forecast.recoveryClasses, 4);
    assert.equal(result.body.data.forecast.canReachTargetWithinScenario, false);
    assert.equal((await f.request('/api/attendance/planner?targetPercent=75')).status, 403);
    assert.equal((await request('/api/attendance/planner?targetPercent=101')).status, 400);
  });

  test('planner rejects missing or repeated scalar query values and permits an omitted scenario', async () => {
    for (const query of ['', '?targetPercent=75&targetPercent=80',
      '?targetPercent=75&remainingClasses=1&remainingClasses=2']) {
      const result = await f.request('/api/attendance/planner' + query, { user: f.student });
      assert.equal(result.status, 400);
      assert.deepEqual(result.body, { success: false,
        message: 'Enter a valid target, subject and whole remaining-class count' });
    }
    const result = await f.request('/api/attendance/planner?targetPercent=75', { user: f.student });
    assert.equal(result.status, 200);
    assert.equal(result.body.data.forecast.remainingClasses, null);
    assert.equal(result.body.data.forecast.forecastOnly, true);
  });

  test('planner withholds advice for unknown historical rosters and does not count cancelled or scheduled classes', async () => {
    await record(await lecture());
    await lecture({ status: 'cancelled' });
    await lecture({ status: 'scheduled' });
    let result = await f.request('/api/attendance/planner?targetPercent=75', { user: f.student });
    assert.equal(result.body.data.forecast.totalClasses, 1);
    assert.equal(result.body.data.forecast.maxAdditionalMisses, 0);
    await record(await f.lecture({ status: 'completed' }));
    result = await f.request('/api/attendance/planner?targetPercent=75', { user: f.student });
    assert.equal(result.body.data.forecast.status, 'incomplete_history');
    assert.equal(result.body.data.forecast.maxAdditionalMisses, null);
    assert.equal(result.body.data.coverage.hasUnknownHistory, true);
  });

  test('a subject scenario cannot hide unclassified orphan history', async () => {
    await record(await lecture({ subject: 'Physics' }));
    const old = await lecture({ subject: 'Unknown historical subject' });
    await record(old);
    await old.deleteOne();
    const result = await f.request('/api/attendance/planner?targetPercent=75&subject=Physics', { user: f.student });
    assert.equal(result.status, 200);
    assert.equal(result.body.data.forecast.status, 'incomplete_history');
    assert.equal(result.body.data.forecast.maxAdditionalMisses, null);
  });
});
