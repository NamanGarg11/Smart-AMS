import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import connectDB from '../src/config/database.js';
import { Attendance, Lecture, QRSession, User } from '../src/models/index.js';
import { recordAttendance } from '../src/services/attendanceService.ts';
import { deriveQR } from '../src/utils/qrProtocol.js';
import { startSession, stopSession } from '../src/utils/sessionLifecycle.js';

test('role and malformed QR rejection need no database connection', async () => {
  assert.equal(mongoose.connection.readyState, 0);
  await assert.rejects(recordAttendance({ student: { role: 'teacher' }, qrData: null }),
    { status: 403, message: 'Only students can mark attendance' });
  for (const qrData of [null, {}, 'null', '[]', '{bad-json', 'x'.repeat(5000)]) {
    await assert.rejects(recordAttendance({ student: { role: 'student' }, qrData }),
      { status: 400, message: 'Invalid QR code format' });
  }
});

describe('attendance service with owned MongoDB and no HTTP server', { concurrency: false }, () => {
  let replica, teacher, student, otherStudent;
  const previous = Object.fromEntries(['QR_ACTIVE_KEY_ID', 'QR_SIGNING_KEYS'].map(key => [key, process.env[key]]));
  before(async () => {
    process.env.QR_ACTIVE_KEY_ID = 'service_fixture';
    process.env.QR_SIGNING_KEYS = JSON.stringify({ service_fixture: '33'.repeat(32) });
    replica = await MongoMemoryReplSet.create({
      binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await connectDB(replica.getUri() + '&monitorCommands=true');
    await Attendance.createIndexes();
    await Lecture.createIndexes();
    await QRSession.createIndexes();
    [teacher, student, otherStudent] = (await User.create([
      { role: 'teacher', name: 'Synthetic teacher', employeeId: 'T001', email: 'teacher@example.com' },
      { role: 'student', name: 'Synthetic student', employeeId: 'S001', email: 'student@example.com', class: 'BSc', section: 'A' },
      { role: 'student', name: 'Synthetic student', employeeId: 'S002', email: 'other@example.com', class: 'BSc', section: 'A' },
    ].map(user => ({ ...user, department: 'Science', password: 'synthetic-password' }))))
      .map(user => user.toObject());
  });
  beforeEach(async () => {
    await Promise.all([Attendance.deleteMany({}), Lecture.deleteMany({}), QRSession.deleteMany({}),
      mongoose.connection.collection('sessionevidences').deleteMany({})]);
  });
  after(async () => {
    try { await mongoose.disconnect(); }
    finally {
      if (replica) await replica.stop();
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });
  const lecture = changes => Lecture.create({ lectureNumber: randomUUID(), lectureName: 'Physics', subject: 'Physics',
    class: 'BSc', section: 'A', department: 'Science', teacherId: teacher._id, teacherName: teacher.name,
    date: new Date('2026-12-01T00:00:00Z'), startTime: '09:00', endTime: '10:00', ...changes });
  const scanFor = lectureId => JSON.stringify({ sessionId: randomUUID(), lectureId: lectureId.toString(),
    token: randomUUID(), timestamp: Date.now() });
  async function active() {
    const row = await lecture();
    const { session } = await startSession(row._id, teacher._id);
    return { lecture: row, session, qrData: JSON.stringify(deriveQR(session)) };
  }
  const mark = (qrData, user = student) => recordAttendance({ student: user, qrData,
    ipAddress: '192.0.2.42', userAgent: 'Synthetic service fixture' });

  test('missing lecture and current cohort rejection precede QR session validation', async () => {
    await assert.rejects(mark(scanFor(new mongoose.Types.ObjectId())), { status: 404, message: 'Lecture not found' });
    const row = await lecture();
    await assert.rejects(mark(scanFor(row._id), { ...student, section: 'B' }),
      { status: 403, message: 'You are not enrolled in this class/section' });
    await assert.rejects(mark(scanFor(row._id)), { status: 400, message: 'Invalid or expired QR code' });
    assert.equal(await Attendance.countDocuments(), 0);
  });

  test('frozen roster admits an earlier member after a cohort move and excludes a later join', async () => {
    const { lecture: row, qrData } = await active();
    await mark(qrData, { ...student, section: 'B' });
    await assert.rejects(mark(qrData, { ...student, _id: new mongoose.Types.ObjectId() }),
      { status: 403, message: 'You are not enrolled in this class/section' });
    assert.equal(await Attendance.countDocuments({ lectureId: row._id }), 1);
  });

  test('signed acceptance inserts only attendance and retains private evidence and model timing', async () => {
    const { lecture: row, session, qrData } = await active();
    const writes = [];
    const client = mongoose.connection.getClient();
    const track = event => {
      if (['insert', 'update', 'delete', 'findAndModify'].includes(event.commandName)) writes.push(event.command);
    };
    client.on('commandStarted', track);
    let result;
    try { result = await mark(qrData); }
    finally { client.off('commandStarted', track); }
    assert.equal(result.alreadyMarked, false);
    assert.equal(result.lecture._id.toString(), row.id);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].insert, 'attendances');
    const stored = await Attendance.findById(result.attendance._id);
    assert.equal(stored.studentId.toString(), student._id.toString());
    assert.equal(stored.studentName, 'Synthetic student');
    assert.equal(stored.studentEmployeeId, 'S001');
    assert.equal(stored.teacherId.toString(), teacher._id.toString());
    assert.equal(stored.teacherName, 'Synthetic teacher');
    assert.equal(stored.lectureName, 'Physics');
    assert.equal(stored.class, 'BSc');
    assert.equal(stored.section, 'A');
    assert.equal(stored.status, 'present');
    assert.equal(stored.source, 'QR_SCAN');
    assert.equal(stored.markedBy, 'QR_SCAN');
    assert.equal(stored.markedAt.getTime(), stored.acceptedAt.getTime());
    assert.equal(stored.qrSessionId, session.sessionId);
    assert.equal(stored.qrProtocol, 'hmac-v1');
    assert.equal(stored.qrKeyId, 'service_fixture');
    assert.equal(stored.qrSlot, JSON.parse(qrData).slot);
    assert.equal(stored.ipAddress, '192.0.2.42');
    assert.equal(stored.userAgent, 'Synthetic service fixture');
    assert.ok(stored.writePreparedAt instanceof Date);
    assert.ok(stored.validationDelayMs >= 0 && stored.validationDelayMs <= 2000);
    assert.equal((await Lecture.findById(row._id)).presentStudents, 0);
    assert.equal((await QRSession.findById(session._id)).scannedBy.length, 0);
  });

  test('own corrected row is recovered before signature and liveness after Stop and payload cleanup', async () => {
    const { session, qrData } = await active();
    const first = await mark(qrData);
    const correctedAt = new Date('2026-12-01T01:00:00Z');
    await Attendance.updateOne({ _id: first.attendance._id }, { status: 'absent', revision: 2,
      markedBy: 'TEACHER_OVERRIDE', lastCorrectedAt: correctedAt, lastCorrectedBy: teacher._id });
    await stopSession(session.sessionId);
    const tampered = JSON.stringify({ ...JSON.parse(qrData), token: '0'.repeat(64) });
    for (const cleanup of [false, true]) {
      if (cleanup) await QRSession.deleteOne({ _id: session._id });
      const retry = await mark(tampered);
      assert.equal(retry.alreadyMarked, true);
      assert.equal(retry.attendance.id, first.attendance.id);
      assert.equal(retry.attendance.status, 'absent');
      assert.equal(retry.attendance.revision, 2);
      assert.equal(retry.attendance.markedBy, 'TEACHER_OVERRIDE');
      assert.equal(retry.attendance.lastCorrectedAt.getTime(), correctedAt.getTime());
      await assert.rejects(mark(qrData, otherStudent), { status: 400, message: 'Invalid or expired QR code' });
    }
    assert.equal(await Attendance.countDocuments(), 1);
  });

  test('wrong signature cannot create an attendance row', async () => {
    const { qrData } = await active();
    await assert.rejects(mark(JSON.stringify({ ...JSON.parse(qrData), token: '0'.repeat(64) })),
      { status: 400, message: 'QR code is invalid or expired; scan the latest code' });
    assert.equal(await Attendance.countDocuments(), 0);
  });

  test('concurrent direct calls return one insertion and the same winning record', async () => {
    const { qrData } = await active();
    const results = await Promise.all(Array.from({ length: 12 }, () => mark(qrData)));
    assert.equal(results.filter(result => !result.alreadyMarked).length, 1);
    assert.equal(results.filter(result => result.alreadyMarked).length, 11);
    assert.equal(new Set(results.map(result => result.attendance.id)).size, 1);
    assert.equal(await Attendance.countDocuments(), 1);
  });

  test('a duplicate from an unrelated index remains a database error', async () => {
    const { qrData } = await active();
    await Attendance.collection.createIndex({ studentName: 1 }, { name: 'synthetic_name_unique', unique: true });
    try {
      await mark(qrData);
      await assert.rejects(mark(qrData, otherStudent), error => {
        assert.equal(error.code, 11000);
        assert.deepEqual(error.keyPattern, { studentName: 1 });
        return true;
      });
      assert.equal(await Attendance.countDocuments(), 1);
    } finally { await Attendance.collection.dropIndex('synthetic_name_unique'); }
  });
});
