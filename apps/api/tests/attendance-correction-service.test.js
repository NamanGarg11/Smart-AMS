import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import connectDB from '../src/config/database.js';
import { Attendance, Lecture, User } from '../src/models/index.js';
import AttendanceAudit from '../src/models/AttendanceAudit.js';
import { correctAttendance } from '../src/services/attendanceCorrectionService.js';

const body = (changes = {}) => ({ status: 'present', reason: '  Teacher verified attendance  ', expectedRevision: null, ...changes });

test('malformed correction bodies are rejected without a database connection', async () => {
  assert.equal(mongoose.connection.readyState, 0);
  for (const submittedBody of [null, [], 'present', {}, body({ extra: true }), body({ status: 'excused' }),
    body({ reason: 12 }), body({ reason: '  ' }), body({ reason: 'x'.repeat(1001) }),
    body({ expectedRevision: undefined }), body({ expectedRevision: -1 }), body({ expectedRevision: '0' }),
    body({ expectedRevision: 0.5 }), body({ expectedRevision: Number.MAX_SAFE_INTEGER + 1 })]) {
    await assert.rejects(correctAttendance({ submittedBody }), { status: 400,
      message: 'Provide a status, a reason of 3–1000 characters and the reviewed record revision' });
  }
});

describe('attendance correction service with owned MongoDB and no HTTP server', { concurrency: false }, () => {
  let replica, teacher, otherTeacher, student;
  before(async () => {
    replica = await MongoMemoryReplSet.create({
      binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await connectDB(replica.getUri());
    await Attendance.createIndexes();
    await Lecture.createIndexes();
    await AttendanceAudit.createIndexes();
    [teacher, otherTeacher, student] = await User.create([
      { role: 'teacher', name: 'Synthetic teacher', employeeId: 'T001', email: 'teacher@example.com' },
      { role: 'teacher', name: 'Synthetic other teacher', employeeId: 'T002', email: 'other@example.com' },
      { role: 'student', name: 'Synthetic student', employeeId: 'S001', email: 'student@example.com', class: 'BSc', section: 'A' },
    ].map(user => ({ ...user, department: 'Science', password: 'synthetic-password' })));
  });
  beforeEach(async () => {
    await Promise.all([Attendance.deleteMany({}), Lecture.deleteMany({}), AttendanceAudit.deleteMany({})]);
  });
  after(async () => {
    try { await mongoose.disconnect(); }
    finally { if (replica) await replica.stop(); }
  });
  const lecture = (changes = {}) => Lecture.create({ lectureNumber: randomUUID(), lectureName: 'Physics', subject: 'Physics',
    class: 'BSc', section: 'A', department: 'Science', teacherId: teacher._id, teacherName: teacher.name,
    date: new Date('2026-12-01T00:00:00Z'), startTime: '09:00', endTime: '10:00',
    status: 'completed', rosterFrozenAt: new Date(), roster: [{ studentId: student._id, name: student.name,
      employeeId: student.employeeId, email: student.email }], ...changes });
  const correct = (row, submittedBody = body(), changes = {}) => correctAttendance({ actorId: teacher._id,
    lectureId: row._id, studentId: student._id, submittedBody, requestId: 'synthetic-correction-request', features: { attendanceOverrides: true }, ...changes });
  const scan = row => Attendance.create({ studentId: student._id, studentName: student.name,
    studentEmployeeId: student.employeeId, lectureId: row._id, lectureName: row.lectureName, class: row.class,
    section: row.section, teacherId: row.teacherId, teacherName: row.teacherName, status: 'present',
    qrSessionId: randomUUID(), qrProtocol: 'hmac-v1', qrSlot: 10, qrKeyId: 'synthetic_key',
    acceptedAt: new Date(), source: 'QR_SCAN', ipAddress: '192.0.2.42', userAgent: 'Synthetic service fixture' });
  const noWrites = async () => {
    assert.equal(await Attendance.countDocuments(), 0);
    assert.equal(await AttendanceAudit.countDocuments(), 0);
    assert.ok((await Lecture.find()).every(row => row.attendanceRevision === 0));
  };

  test('missing lecture, foreign owner and non-roster student produce their existing errors', async () => {
    await assert.rejects(correct({ _id: new mongoose.Types.ObjectId() }), { status: 404, message: 'Lecture not found' });
    const row = await lecture();
    await assert.rejects(correct(row, body(), { actorId: otherTeacher._id }), { status: 403, message: 'Access denied' });
    await assert.rejects(correct(row, body(), { studentId: new mongoose.Types.ObjectId() }),
      { status: 403, message: "Student is not in this lecture's eligible roster" });
    await noWrites();
  });

  test('deleted, scheduled, cancelled and unfrozen lectures are not editable', async () => {
    for (const changes of [{ deletedAt: new Date() }, { status: 'scheduled' }, { status: 'cancelled' },
      { rosterFrozenAt: undefined, roster: undefined }]) {
      await assert.rejects(correct(await lecture(changes)), { status: 409,
        message: 'This lecture has no editable frozen roster' });
    }
    await noWrites();
  });

  test('frozen membership survives a current cohort move and creates the projected manual row and audit', async () => {
    const row = await lecture({ status: 'active' });
    await User.updateOne({ _id: student._id }, { section: 'B' });
    try {
      const result = await correct(row);
      assert.deepEqual(Object.keys(result).sort(), ['id', 'lastCorrectedAt', 'revision', 'source', 'status']);
      assert.equal(result.status, 'present');
      assert.equal(result.source, 'TEACHER_OVERRIDE');
      assert.equal(result.revision, 1);
      assert.ok(result.lastCorrectedAt instanceof Date);
      const stored = await Attendance.findById(result.id);
      assert.equal(stored.studentName, 'Synthetic student');
      assert.equal(stored.studentEmployeeId, 'S001');
      assert.equal(stored.teacherId.toString(), teacher.id);
      assert.equal(stored.teacherName, 'Synthetic teacher');
      assert.equal(stored.lectureName, 'Physics');
      assert.equal(stored.class, 'BSc');
      assert.equal(stored.section, 'A');
      assert.equal(stored.markedBy, 'TEACHER_OVERRIDE');
      assert.equal(stored.lastCorrectedBy.toString(), teacher.id);
      assert.equal(stored.qrSessionId, undefined);
      assert.equal(stored.acceptedAt, undefined);
      assert.equal(stored.markedAt.getTime(), result.lastCorrectedAt.getTime());
      assert.equal((await Lecture.findById(row._id)).attendanceRevision, 1);
      const audit = await AttendanceAudit.findOne().lean();
      assert.equal(audit.attendanceId.toString(), result.id.toString());
      assert.equal(audit.lectureId.toString(), row.id);
      assert.equal(audit.studentId.toString(), student.id);
      assert.equal(audit.actorId.toString(), teacher.id);
      assert.equal(audit.reason, 'Teacher verified attendance');
      assert.equal(audit.requestId, 'synthetic-correction-request');
      assert.equal(audit.before, null);
      assert.deepEqual(audit.after, { status: 'present', revision: 1, markedBy: 'TEACHER_OVERRIDE', markedAt: stored.markedAt });
      assert.equal(audit.createdAt.getTime(), result.lastCorrectedAt.getTime());
    } finally { await User.updateOne({ _id: student._id }, { section: 'A' }); }
  });

  test('mixed-case targets use canonical frozen identity and require the exact reviewed revision', async () => {
    const studentId = 'abcdefabcdefabcdefabcdef';
    const row = await lecture({ roster: [{ studentId: new mongoose.Types.ObjectId(studentId),
      name: 'Synthetic historical student', employeeId: 'S-CASE', email: 'case@example.com' }] });
    const first = await correct(row, body(), { studentId: studentId.toUpperCase() });
    const second = await correct(row, body({ status: 'late', expectedRevision: 1 }), { studentId: 'aBcDeFaBcDeFaBcDeFaBcDeF' });
    assert.equal(second.id.toString(), first.id.toString());
    assert.equal(second.revision, 2);
    for (const expectedRevision of [null, 0, 1, 3]) {
      await assert.rejects(correct(row, body({ expectedRevision }), { studentId }), { status: 409,
        message: 'Attendance changed. Reload and review the current record before saving' });
    }
    const stored = await Attendance.findOne();
    assert.equal(stored.studentId.toString(), studentId);
    assert.equal(stored.studentEmployeeId, 'S-CASE');
    assert.equal(await Attendance.countDocuments(), 1);
    assert.equal((await Lecture.findById(row._id)).attendanceRevision, 2);
    const audits = await AttendanceAudit.find().sort({ 'after.revision': 1 });
    assert.deepEqual(audits.map(audit => audit.before?.revision ?? null), [null, 1]);
    assert.deepEqual(audits.map(audit => audit.after.revision), [1, 2]);
    assert.ok(audits.every(audit => audit.studentId.toString() === studentId));
  });

  test('legacy revision zero corrections preserve private scan evidence and original marking time', async () => {
    const row = await lecture();
    const original = await scan(row);
    await Attendance.collection.updateOne({ _id: original._id }, { $unset: { revision: '' } });
    await assert.rejects(correct(row, body()), { status: 409 });
    const result = await correct(row, body({ status: 'absent', expectedRevision: 0 }));
    const stored = await Attendance.findById(original._id);
    assert.equal(result.source, 'QR_SCAN');
    assert.equal(stored.status, 'absent');
    assert.equal(stored.revision, 1);
    assert.equal(stored.markedBy, 'TEACHER_OVERRIDE');
    for (const field of ['qrSessionId', 'qrProtocol', 'qrKeyId', 'qrSlot', 'ipAddress', 'userAgent', 'validationDelayMs']) {
      assert.equal(stored[field], original[field]);
    }
    for (const field of ['acceptedAt', 'markedAt', 'writePreparedAt']) assert.equal(stored[field].getTime(), original[field].getTime());
    const audit = await AttendanceAudit.findOne().lean();
    assert.deepEqual(audit.before, { status: 'present', revision: 0, markedBy: 'QR_SCAN', markedAt: original.markedAt });
    assert.deepEqual(audit.after, { status: 'absent', revision: 1, markedBy: 'TEACHER_OVERRIDE', markedAt: original.markedAt });
    await assert.rejects(correct(row, body({ expectedRevision: 0 })), { status: 409 });
    assert.equal(await AttendanceAudit.countDocuments(), 1);
  });

  test('audit insertion failure propagates and rolls back attendance and lecture guard together', async () => {
    await mongoose.connection.db.command({ collMod: 'attendanceaudits',
      validator: { reason: { $eq: 'impossible-fixture' } }, validationLevel: 'strict' });
    try {
      for (const existing of [false, true]) {
        const row = await lecture();
        const original = existing ? await scan(row) : null;
        await assert.rejects(correct(row, body({ status: 'absent', expectedRevision: existing ? 0 : null })), error => {
          assert.equal(error.code, 121);
          assert.equal(error.status, undefined);
          return true;
        });
        assert.equal((await Lecture.findById(row._id)).attendanceRevision, 0);
        const stored = await Attendance.findOne({ lectureId: row._id });
        if (existing) {
          assert.equal(stored.id, original.id);
          assert.equal(stored.status, 'present');
          assert.equal(stored.revision, 0);
          assert.equal(stored.lastCorrectedAt, undefined);
        } else assert.equal(stored, null);
        assert.equal(await AttendanceAudit.countDocuments(), 0);
      }
    } finally { await mongoose.connection.db.command({ collMod: 'attendanceaudits', validator: {} }); }
  });

  test('concurrent first marks and existing corrections each produce one winner and one audit', async () => {
    for (const existing of [false, true]) {
      const row = await lecture();
      if (existing) await scan(row);
      const results = await Promise.allSettled(['late', 'absent'].map(status => correct(row,
        body({ status, expectedRevision: existing ? 0 : null }))));
      assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
      const loser = results.find(result => result.status === 'rejected').reason;
      assert.ok(loser.status === 409 || (loser.code === 11000 && loser.keyPattern?.studentId === 1 && loser.keyPattern?.lectureId === 1));
      assert.equal(await Attendance.countDocuments({ lectureId: row._id }), 1);
      assert.equal(await AttendanceAudit.countDocuments({ lectureId: row._id }), 1);
      assert.equal((await Attendance.findOne({ lectureId: row._id })).revision, 1);
      assert.equal((await Lecture.findById(row._id)).attendanceRevision, 1);
    }
  });

  test('database casting and unrelated duplicate errors propagate for the HTTP adapter', async () => {
    await assert.rejects(correct({ _id: 'invalid-object-id' }), { name: 'CastError' });
    await Attendance.collection.createIndex({ studentName: 1 }, { name: 'synthetic_name_unique', unique: true });
    try {
      await correct(await lecture());
      const other = await lecture();
      await assert.rejects(correct(other), error => {
        assert.equal(error.code, 11000);
        assert.deepEqual(error.keyPattern, { studentName: 1 });
        assert.equal(error.status, undefined);
        return true;
      });
      assert.equal((await Lecture.findById(other._id)).attendanceRevision, 0);
      assert.equal(await Attendance.countDocuments(), 1);
      assert.equal(await AttendanceAudit.countDocuments(), 1);
    } finally { await Attendance.collection.dropIndex('synthetic_name_unique'); }
  });
});
