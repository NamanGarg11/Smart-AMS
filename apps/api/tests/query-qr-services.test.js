import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import connectDB from '../src/config/database.js';
import { Attendance, Lecture, QRSession } from '../src/models/index.js';
import SessionEvidence from '../src/models/SessionEvidence.js';
import AttendanceAudit from '../src/models/AttendanceAudit.js';
import { startSession } from '../src/utils/sessionLifecycle.js';

// These fixtures own MongoDB only: application routing/authentication is covered by the HTTP contract suites.
describe('QR and attendance query services without HTTP', { concurrency: false }, () => {
  let replica;
  const teacher = { _id: new mongoose.Types.ObjectId(), role: 'teacher', name: 'Synthetic teacher' };
  const foreign = { _id: new mongoose.Types.ObjectId(), role: 'teacher' };
  const student = { _id: new mongoose.Types.ObjectId(), role: 'student', class: 'BSc', section: 'A', name: 'Synthetic student' };
  const previous = Object.fromEntries(['QR_ACTIVE_KEY_ID', 'QR_SIGNING_KEYS'].map(key => [key, process.env[key]]));
  before(async () => {
    process.env.QR_ACTIVE_KEY_ID = 'query_fixture';
    process.env.QR_SIGNING_KEYS = JSON.stringify({ query_fixture: '33'.repeat(32) });
    replica = await MongoMemoryReplSet.create({ binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await connectDB(replica.getUri());
    await Promise.all([Attendance.createIndexes(), Lecture.createIndexes(), AttendanceAudit.createIndexes()]);
  });
  beforeEach(async () => {
    await Promise.all([Attendance.deleteMany({}), Lecture.deleteMany({}), QRSession.deleteMany({}),
      SessionEvidence.deleteMany({}), AttendanceAudit.deleteMany({})]);
  });
  after(async () => {
    try { await mongoose.disconnect(); } finally { if (replica) await replica.stop(); }
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  const roster = [{ studentId: student._id, name: student.name, employeeId: 'S001', email: 'student@example.com' }];
  const lecture = (changes = {}) => Lecture.create({ lectureNumber: randomUUID(), lectureName: 'Physics', subject: 'Physics',
    class: 'BSc', section: 'A', department: 'Science', teacherId: teacher._id, teacherName: teacher.name,
    date: new Date('2026-12-01T00:00:00Z'), startTime: '09:00', endTime: '10:00', status: 'completed',
    rosterFrozenAt: new Date(), roster, ...changes });
  const record = (row, changes = {}) => Attendance.create({ studentId: student._id, studentName: student.name,
    studentEmployeeId: 'S001', lectureId: row._id, lectureName: row.lectureName, class: row.class, section: row.section,
    teacherId: row.teacherId, teacherName: row.teacherName, status: 'present', qrSessionId: randomUUID(), ...changes });
  const qrInput = (session, actorId = teacher._id) => ({ sessionId: session.sessionId, actorId });

  test('QR ownership and missing lecture precede live rendering and mutation', async () => {
    const { refreshOwnedQR, stopOwnedQR, ownedQRStatus } = await import('../src/services/qrService.js');
    const row = await lecture({ status: 'scheduled' });
    const { session } = await startSession(row._id, teacher._id);
    // Missing signing configuration would fail rendering if an unauthorized request reached it.
    delete process.env.QR_SIGNING_KEYS;
    try {
      for (const operation of [refreshOwnedQR, stopOwnedQR, ownedQRStatus]) {
        await assert.rejects(operation(qrInput(session, foreign._id)), { code: 'QR_ACCESS_REJECTED', status: 403 });
      }
      assert.equal((await QRSession.findById(session._id)).isActive, true);
      await row.deleteOne();
      await assert.rejects(ownedQRStatus(qrInput(session)), { status: 404 });
      await assert.rejects(stopOwnedQR({ sessionId: randomUUID(), actorId: teacher._id }), { status: 404 });
    } finally { process.env.QR_SIGNING_KEYS = JSON.stringify({ query_fixture: '33'.repeat(32) }); }
  });

  test('QR refresh and status retain display timing and count persisted session attendance', async () => {
    const { refreshOwnedQR, ownedQRStatus } = await import('../src/services/qrService.js');
    const row = await lecture({ status: 'scheduled' });
    const { session } = await startSession(row._id, teacher._id);
    await record(row, { qrSessionId: session.sessionId });
    await QRSession.updateOne({ _id: session._id }, { scannedBy: [{ studentId: student._id }, { studentId: foreign._id }] });
    const refreshed = await refreshOwnedQR(qrInput(session));
    const status = await ownedQRStatus(qrInput(session));
    assert.match(refreshed.token, /^[0-9a-f]{64}$/);
    assert.equal(status.currentToken, status.token);
    assert.equal(status.scannedCount, 1);
    assert.equal(status.lecture.teacherId.toString(), teacher._id.toString());
    assert.ok(status.timeRemaining > 0 && status.timeRemaining <= 60000);
    assert.ok(status.startTime instanceof Date && status.endTime instanceof Date);
    assert.equal(status.tokenGeneratedAt.getTime(), status.timestamp);
    assert.ok(status.nextRotationAt > status.timestamp);
  });

  test('expired QR status commits Stop and retained evidence remains token-free and idempotently stoppable', async () => {
    const { ownedQRStatus, stopOwnedQR, refreshOwnedQR } = await import('../src/services/qrService.js');
    const row = await lecture({ status: 'scheduled' });
    const { session } = await startSession(row._id, teacher._id);
    const endTime = new Date(Date.now() - 1);
    await QRSession.updateOne({ _id: session._id }, { endTime });
    const expired = await ownedQRStatus(qrInput(session));
    assert.equal(expired.isActive, false);
    assert.equal(expired.timeRemaining, 0);
    assert.equal(expired.endTime.getTime(), endTime.getTime());
    assert.equal((await Lecture.findById(row._id)).status, 'completed');
    assert.equal((await SessionEvidence.findById(session.sessionId)).endedReason, 'expired');
    await QRSession.deleteOne({ _id: session._id });
    await stopOwnedQR(qrInput(session));
    await stopOwnedQR(qrInput(session));
    const retained = await ownedQRStatus(qrInput(session));
    assert.equal(retained.isActive, false);
    assert.equal(retained.sessionId, session.sessionId);
    for (const key of ['token', 'qrData', 'qrCodeDataURL']) assert.equal(key in retained, false);
    await assert.rejects(refreshOwnedQR(qrInput(session)), { code: 'QR_SESSION_ENDED' });
    await assert.rejects(ownedQRStatus(qrInput(session, foreign._id)), { status: 403 });
  });

  test('QR Stop rolls back lifecycle changes if durable evidence cannot be written', async () => {
    const { stopOwnedQR } = await import('../src/services/qrService.js');
    const row = await lecture({ status: 'scheduled' });
    const { session } = await startSession(row._id, teacher._id);
    await mongoose.connection.db.command({ collMod: 'sessionevidences', validator: { endedReason: { $exists: false } }, validationLevel: 'strict' });
    try {
      await assert.rejects(stopOwnedQR(qrInput(session)), error => error.code === 121);
      assert.equal((await QRSession.findById(session._id)).isActive, true);
      assert.equal((await Lecture.findById(row._id)).status, 'active');
      assert.equal((await SessionEvidence.findById(session.sessionId)).endedAt, undefined);
    } finally { await mongoose.connection.db.command({ collMod: 'sessionevidences', validator: {} }); }
  });

  test('student and teacher report paging uses full owner scope, deleted history and stable ObjectId order', async () => {
    const { studentAttendanceReport, teacherAttendanceReport } = await import('../src/services/attendanceReportService.js');
    const rows = [await lecture({ deletedAt: new Date() }), await lecture(), await lecture({ teacherId: foreign._id }), await lecture()];
    const marks = [await record(rows[0]), await record(rows[1], { status: 'late' }), await record(rows[2])];
    const first = await studentAttendanceReport({ actor: teacher, studentId: student._id, query: { limit: '1' } });
    const second = await studentAttendanceReport({ actor: teacher, studentId: student._id, query: { limit: '1', page: '2' } });
    assert.deepEqual(first.statistics, { totalClasses: 3, presentClasses: 1, lateClasses: 1, attendedClasses: 2, absentClasses: 1, attendancePercentage: 67 });
    assert.deepEqual(first.pagination, { current: 1, pages: 2, total: 2 });
    assert.equal(first.attendance[0]._id.toString(), marks[1].id);
    assert.equal(second.attendance[0]._id.toString(), marks[0].id);
    assert.ok(first.attendance[0]._id instanceof mongoose.Types.ObjectId);
    const teacherResult = await teacherAttendanceReport({ actor: teacher, query: { limit: '1' } });
    assert.deepEqual(teacherResult.summary, { totalLectures: 3, totalStudents: 1, totalOpportunities: 3, attended: 2, coveredLectures: 3, averageAttendance: 67 });
    assert.equal(teacherResult.report.length, 1);
    const self = await studentAttendanceReport({ actor: student, query: {} });
    assert.equal(self.statistics.totalClasses, 4);
    const empty = await studentAttendanceReport({ actor: teacher, studentId: new mongoose.Types.ObjectId(), query: {} });
    assert.equal(empty.statistics.totalClasses, 0);
  });

  test('lecture report uses frozen snapshots, absent rows, boundary evidence and feature eligibility', async () => {
    const { lectureAttendanceReport } = await import('../src/services/attendanceReportService.js');
    const missing = new mongoose.Types.ObjectId();
    const row = await lecture({ roster: [...roster, { studentId: missing }] });
    const mark = await record(row, { status: 'late', acceptedAt: new Date('2026-12-01T10:00:00Z'), createdAt: new Date('2026-12-01T10:00:03Z') });
    await SessionEvidence.collection.insertOne({ _id: mark.qrSessionId, lectureId: row._id, teacherId: teacher._id });
    const report = await lectureAttendanceReport({ actorId: teacher._id, lectureId: row._id, attendanceOverrides: true });
    assert.deepEqual(report.statistics, { totalStudents: 2, presentCount: 0, lateCount: 1, attendedCount: 1, absentCount: 1, attendancePercentage: 50 });
    assert.equal(report.attendance[0].boundaryReview, 'needs_review');
    assert.equal(report.attendance[1].status, 'absent');
    assert.equal(report.features.attendanceOverridesEnabled, true);
    await assert.rejects(lectureAttendanceReport({ actorId: foreign._id, lectureId: row._id }), { code: 'REPORT_ACCESS_REJECTED', status: 403 });
    await row.updateOne({ deletedAt: new Date() });
    assert.equal((await lectureAttendanceReport({ actorId: teacher._id, lectureId: row._id, attendanceOverrides: true })).features.attendanceOverridesEnabled, false);
  });

  test('legacy and orphan history withholds filtered planner advice and retains unknown denominators', async () => {
    const { studentAttendanceReport, teacherAttendanceReport, attendancePlannerReport, lectureAttendanceReport } = await import('../src/services/attendanceReportService.js');
    await record(await lecture());
    const legacy = await lecture({ rosterFrozenAt: undefined, roster: undefined, subject: 'History' });
    await record(legacy);
    const report = await lectureAttendanceReport({ actorId: teacher._id, lectureId: legacy._id, attendanceOverrides: true });
    assert.equal(report.statistics.totalStudents, null);
    assert.equal(report.features.attendanceOverridesEnabled, false);
    const all = await teacherAttendanceReport({ actor: teacher, query: {} });
    assert.equal(all.coverage.unknownRosterLectures, 1);
    await legacy.deleteOne();
    const history = await studentAttendanceReport({ actor: student, query: {} });
    assert.equal(history.coverage.orphanRecords, 1);
    assert.ok(history.attendance.some(mark => mark.lectureId.equals(legacy._id)));
    const planner = await attendancePlannerReport({ actor: student, query: { subject: 'Physics', targetPercent: '75', remainingClasses: '3', studentId: foreign._id } });
    assert.equal(planner.forecast.totalClasses, 1);
    assert.equal(planner.forecast.status, 'incomplete_history');
    assert.equal(planner.forecast.maxAdditionalMisses, null);
    assert.equal(planner.coverage.hasUnknownHistory, true);
  });

  test('audit query checks owner before filters and uses bounded stable history for the selected student', async () => {
    const { attendanceAuditReport } = await import('../src/services/attendanceReportService.js');
    const row = await lecture({ deletedAt: new Date() });
    const createdAt = new Date();
    const entries = await AttendanceAudit.create([1, 2, 3].map(revision => ({ attendanceId: new mongoose.Types.ObjectId(), lectureId: row._id,
      studentId: revision === 3 ? foreign._id : student._id, actorId: teacher._id, reason: 'Synthetic correction', requestId: 'synthetic-request',
      before: null, after: { status: 'late', revision }, createdAt })));
    const input = { actorId: teacher._id, lectureId: row._id, studentId: student._id, query: { limit: '1' } };
    const first = await attendanceAuditReport(input);
    const second = await attendanceAuditReport({ ...input, query: { limit: '1', page: '2' } });
    assert.deepEqual(first.pagination, { current: 1, pages: 2, total: 2 });
    assert.equal(first.entries[0]._id.toString(), entries[1].id);
    assert.equal(second.entries[0]._id.toString(), entries[0].id);
    assert.equal(first.entries[0].reason, 'Synthetic correction');
    await assert.rejects(attendanceAuditReport({ ...input, actorId: foreign._id, query: { page: '0' } }), { status: 403 });
    await assert.rejects(attendanceAuditReport({ ...input, query: { page: '0' } }), { status: 400 });
    await assert.rejects(attendanceAuditReport({ ...input, lectureId: new mongoose.Types.ObjectId() }), { status: 404 });
  });
});
