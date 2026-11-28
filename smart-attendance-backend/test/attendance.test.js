import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import { createApp } from '../app.js';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { Attendance, Lecture, QRSession, User } from '../models/index.js';

describe('authoritative attendance scans', { concurrency: false }, () => {
  let replica, server, baseUrl, teacher, student, otherStudent, foreignStudent;
  const originalSecret = process.env.JWT_SECRET;
  const secret = 'synthetic-attendance-test-secret';
  before(async () => {
    process.env.JWT_SECRET = secret;
    replica = await MongoMemoryReplSet.create({
      binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(replica.getUri(), { autoIndex: false, monitorCommands: true });
    await Attendance.createIndexes();
    [teacher, student, otherStudent, foreignStudent] = await User.create([
      { name: 'Teacher', email: 'teacher@example.com', employeeId: 'T001', role: 'teacher' },
      { name: 'Student', email: 'student@example.com', employeeId: 'S001', role: 'student', class: 'BSc', section: 'A' },
      { name: 'Other Student', email: 'other@example.com', employeeId: 'S002', role: 'student', class: 'BSc', section: 'A' },
      { name: 'Foreign Student', email: 'foreign@example.com', employeeId: 'S003', role: 'student', class: 'BSc', section: 'B' },
    ].map(user => ({ ...user, department: 'Science', password: 'disposable-password' })));
    const app = createApp({});
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    if (replica) await replica.stop();
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });
  beforeEach(async () => {
    await Attendance.deleteMany({});
    await QRSession.deleteMany({});
    await Lecture.deleteMany({});
  });
  async function request(path, user = student, body) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${jwt.sign({ userId: user._id }, secret)}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  }
  async function fixture() {
    const lecture = await Lecture.create({ lectureNumber: '1', lectureName: 'Physics', subject: 'Physics',
      class: 'BSc', section: 'A', department: 'Science', teacherId: teacher._id, teacherName: teacher.name,
      date: new Date(), startTime: '09:00', endTime: '10:00', status: 'active', totalStudents: 2 });
    const sessionId = randomUUID();
    const token = randomUUID();
    const qrData = JSON.stringify({ sessionId, lectureId: lecture._id, token, timestamp: Date.now() });
    const session = await QRSession.create({ sessionId, lectureId: lecture._id, currentToken: token,
      tokenGeneratedAt: new Date(), endTime: new Date(Date.now() + 60000), qrData });
    return { lecture, session, qrData };
  }
  const mark = (qrData, user = student) => request('/api/attendance/mark', user, { qrData });

  test('a valid scan inserts one row with acceptance metadata and makes no shared writes', async () => {
    const { lecture, session, qrData } = await fixture();
    const writes = [];
    const client = mongoose.connection.getClient();
    const onCommand = event => {
      if (['insert', 'update', 'findAndModify', 'delete'].includes(event.commandName)) writes.push(event.command);
    };
    client.on('commandStarted', onCommand);
    let result;
    try { result = await mark(qrData); }
    finally { client.off('commandStarted', onCommand); }
    assert.equal(result.status, 200);
    assert.equal(result.body.alreadyMarked, false);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].insert, 'attendances');
    const row = await Attendance.findOne();
    assert.ok(row.acceptedAt instanceof Date);
    assert.equal(row.qrProtocol, 'legacy-uuid-v1');
    assert.equal(row.source, 'QR_SCAN');
    assert.equal(row.qrSessionId, session.sessionId);
    assert.equal((await Lecture.findById(lecture._id)).presentStudents, 0);
    assert.equal((await QRSession.findById(session._id)).scannedBy.length, 0);
  });

  test('parallel scans return one new success and the same existing record', async () => {
    const { qrData } = await fixture();
    const results = await Promise.all(Array.from({ length: 12 }, () => mark(qrData)));
    assert.ok(results.every(result => result.status === 200));
    assert.equal(results.filter(result => result.body.alreadyMarked === false).length, 1);
    assert.equal(results.filter(result => result.body.alreadyMarked === true).length, 11);
    assert.equal(new Set(results.map(result => result.body.data.attendance._id)).size, 1);
    assert.equal(await Attendance.countDocuments(), 1);
  });

  test('lost-response retry survives expiry, Stop and session cleanup without overwriting correction', async () => {
    const { lecture, session, qrData } = await fixture();
    assert.equal((await mark(qrData)).status, 200);
    await Attendance.updateOne({ lectureId: lecture._id }, { status: 'late', markedBy: 'TEACHER' });
    await QRSession.updateOne({ _id: session._id }, { isActive: false, endTime: new Date(0), tokenGeneratedAt: new Date(0) });
    for (const remove of [false, true]) {
      if (remove) await QRSession.deleteOne({ _id: session._id });
      const retry = await mark(qrData);
      assert.equal(retry.status, 200);
      assert.equal(retry.body.alreadyMarked, true);
      assert.equal(retry.body.data.attendance.status, 'late');
      assert.equal(retry.body.data.attendance.markedBy, 'TEACHER');
    }
    assert.equal(await Attendance.countDocuments(), 1);
  });

  test('retry checks current cohort and always scopes records to the authenticated student', async () => {
    const { qrData } = await fixture();
    const first = await mark(qrData);
    assert.equal((await mark(qrData, foreignStudent)).status, 403);
    const second = await mark(qrData, otherStudent);
    assert.equal(second.status, 200);
    assert.notEqual(second.body.data.attendance._id, first.body.data.attendance._id);
    await User.updateOne({ _id: student._id }, { section: 'B' });
    try { assert.equal((await mark(qrData)).status, 403); }
    finally { await User.updateOne({ _id: student._id }, { section: 'A' }); }
  });

  test('expired or wrong tokens cannot create a new attendance row', async () => {
    const { session, qrData } = await fixture();
    assert.equal((await mark(JSON.stringify({ ...JSON.parse(qrData), token: randomUUID() }))).status, 400);
    await QRSession.updateOne({ _id: session._id }, { tokenGeneratedAt: new Date(Date.now() - 7000) });
    assert.equal((await mark(qrData)).status, 400);
    await QRSession.updateOne({ _id: session._id }, { tokenGeneratedAt: new Date(), endTime: new Date(0) });
    assert.equal((await mark(qrData)).status, 400);
    assert.equal(await Attendance.countDocuments(), 0);
  });

  test('malformed, oversized and operator-shaped payloads are rejected', async () => {
    const { qrData } = await fixture();
    const data = JSON.parse(qrData);
    for (const payload of [null, {}, 'null', '[]', '{bad-json', 'x'.repeat(5000),
      JSON.stringify({ ...data, sessionId: { $ne: null } }),
      JSON.stringify({ ...data, lectureId: { $ne: null } }),
      JSON.stringify({ ...data, token: { $ne: null } })]) {
      assert.equal((await mark(payload)).status, 400);
    }
    assert.equal(await Attendance.countDocuments(), 0);
  });

  test('session cannot be used to mark a different lecture', async () => {
    const first = await fixture();
    const second = await fixture();
    const result = await mark(JSON.stringify({ ...JSON.parse(first.qrData), lectureId: second.lecture._id }));
    assert.equal(result.status, 400);
    assert.equal(await Attendance.countDocuments(), 0);
  });

  test('legacy scannedBy cannot prevent recovery from an earlier partial write', async () => {
    const { session, qrData } = await fixture();
    await QRSession.updateOne({ _id: session._id }, { $push: { scannedBy: { studentId: student._id } } });
    assert.equal((await mark(qrData)).status, 200);
    assert.equal(await Attendance.countDocuments(), 1);
  });

  test('lecture DTOs and QR status derive counts from attendance, including corrections', async () => {
    const { lecture, session, qrData } = await fixture();
    await mark(qrData);
    await mark(qrData, otherStudent);
    await Attendance.updateOne({ studentId: otherStudent._id }, { status: 'late' });
    await Lecture.updateOne({ _id: lecture._id }, { presentStudents: 99 });
    const status = await request(`/api/qr/status/${session.sessionId}`, teacher);
    assert.equal(status.body.data.scannedCount, 2);
    for (const [path, user] of [['/api/lectures', teacher], ['/api/lectures/student', student], [`/api/lectures/${lecture._id}`, teacher]]) {
      const result = await request(path, user);
      assert.equal(result.status, 200);
      const dto = result.body.data.lecture || result.body.data.lectures[0];
      assert.equal(dto.presentStudents, 1);
    }
  });

  test('student token fetch is denied for own, foreign and guessed sessions without QR disclosure', async () => {
    const { session, qrData } = await fixture();
    for (const user of [student, foreignStudent]) {
      for (const sessionId of [session.sessionId, randomUUID()]) {
        const result = await request(`/api/attendance/qr/${sessionId}`, user);
        assert.equal(result.status, 403);
        const serialized = JSON.stringify(result.body);
        assert.equal(serialized.includes(session.currentToken), false);
        assert.equal(serialized.includes(qrData), false);
        assert.equal('data' in result.body, false);
      }
    }
    assert.equal((await request(`/api/qr/status/${session.sessionId}`, teacher)).status, 200);
  });

  test('student token denial does not mutate an expired session', async () => {
    const { session } = await fixture();
    await QRSession.updateOne({ _id: session._id }, { endTime: new Date(0) });
    const result = await request(`/api/attendance/qr/${session.sessionId}`);
    assert.equal(result.status, 403);
    assert.equal((await QRSession.findById(session._id)).isActive, true);
  });

  test('database insertion errors stay errors and expose no database internals', async t => {
    t.mock.method(console, 'error', () => {});
    const { qrData } = await fixture();
    await mongoose.connection.db.command({ collMod: Attendance.collection.name,
      validator: { studentName: { $eq: 'internal-secret-validator' } }, validationLevel: 'strict' });
    try {
      const result = await mark(qrData);
      assert.equal(result.status, 500);
      assert.equal(JSON.stringify(result.body).includes('internal-secret-validator'), false);
      assert.equal(await Attendance.countDocuments(), 0);
    } finally {
      await mongoose.connection.db.command({ collMod: Attendance.collection.name, validator: {} });
    }
  });
});
