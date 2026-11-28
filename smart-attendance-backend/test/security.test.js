import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, describe, test } from 'node:test';
import { createApp } from '../app.js';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { Lecture, QRSession, User } from '../models/index.js';

describe('backend security regressions', { concurrency: false }, () => {
  let database;
  let server;
  let baseUrl;
  let owner;
  let otherTeacher;
  const testSecret = 'disposable-test-signing-secret-not-a-production-credential';
  const originalSecret = process.env.JWT_SECRET;

  before(async () => {
    process.env.JWT_SECRET = testSecret;
    // Official replica-set API: https://typegoose.github.io/mongodb-memory-server/docs/guides/quick-start-guide/
    database = await MongoMemoryReplSet.create({
      binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(database.getUri(), { autoIndex: false });
    [owner, otherTeacher] = await User.create([
      { name: 'Owner Teacher', email: 'owner@example.com', employeeId: 'T001',
        password: 'disposable-password', role: 'teacher', department: 'Science' },
      { name: 'Other Teacher', email: 'other@example.com', employeeId: 'T002',
        password: 'disposable-password', role: 'teacher', department: 'Science' },
    ]);
    const app = createApp({});
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await mongoose.disconnect();
    if (database) await database.stop();
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });

  beforeEach(async () => {
    await QRSession.deleteMany({});
    await Lecture.deleteMany({});
  });

  const tokenFor = user => jwt.sign({ userId: user._id.toString(), role: user.role }, testSecret, { noTimestamp: true });

  async function request(path, { user = owner, method = 'GET', body } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { Authorization: `Bearer ${tokenFor(user)}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  }

  async function lectureAndSession(status = 'active') {
    const lecture = await Lecture.create({
      lectureNumber: '1', lectureName: 'Physics', subject: 'Physics', class: 'BSc',
      section: 'A', department: 'Science', teacherId: owner._id, teacherName: owner.name,
      date: new Date('2026-11-28T00:00:00Z'), startTime: '09:00', endTime: '10:00',
      status, qrSessionActive: status === 'active',
    });
    const session = await QRSession.create({
      sessionId: 'c101a75b-bd46-482e-acdd-efadf8dd1922', lectureId: lecture._id,
      currentToken: 'original-token', tokenGeneratedAt: new Date(),
      endTime: new Date(Date.now() + 60_000),
      qrData: JSON.stringify({ sessionId: 'c101a75b-bd46-482e-acdd-efadf8dd1922',
        lectureId: lecture._id, token: 'original-token', timestamp: Date.now() }),
    });
    return { lecture, session };
  }

  test('another teacher cannot rotate a QR token', async () => {
    const { session } = await lectureAndSession();
    const response = await request(`/api/qr/refresh/${session.sessionId}`, { user: otherTeacher, method: 'POST' });
    assert.equal(response.status, 403);
    assert.equal((await QRSession.findById(session._id)).currentToken, 'original-token');
  });

  test('another teacher cannot read a live QR token', async () => {
    const { session } = await lectureAndSession();
    const response = await request(`/api/qr/status/${session.sessionId}`, { user: otherTeacher });
    assert.equal(response.status, 403);
    assert.equal(JSON.stringify(response.body).includes('original-token'), false);
  });

  test('owner can refresh and read their QR session', async () => {
    const { session } = await lectureAndSession();
    const refreshed = await request(`/api/qr/refresh/${session.sessionId}`, { method: 'POST' });
    assert.equal(refreshed.status, 200);
    assert.match(refreshed.body.data.qrCodeDataURL, /^data:image\/png;base64,/);
    const status = await request(`/api/qr/status/${session.sessionId}`);
    assert.equal(status.status, 200);
    assert.equal(status.body.data.currentToken, refreshed.body.data.token);
    assert.equal((await QRSession.findById(session._id)).currentToken, refreshed.body.data.token);
  });

  test('orphaned sessions are rejected without exposing tokens or mutation', async () => {
    const { lecture, session } = await lectureAndSession();
    await Lecture.deleteOne({ _id: lecture._id });
    for (const [action, method] of [['status', 'GET'], ['refresh', 'POST'], ['stop', 'POST']]) {
      const response = await request(`/api/qr/${action}/${session.sessionId}`, { method });
      assert.equal(response.status, 404, action);
      assert.equal(JSON.stringify(response.body).includes('original-token'), false);
    }
    assert.equal((await QRSession.findById(session._id)).isActive, true);
  });

  test('lecture update rejects protected fields without applying a partial update', async () => {
    const { lecture } = await lectureAndSession('scheduled');
    const response = await request(`/api/lectures/${lecture._id}`, { method: 'PUT', body: {
      lectureName: 'Hijacked', teacherId: otherTeacher._id.toString(), status: 'active', presentStudents: 99,
    } });
    assert.equal(response.status, 400);
    const stored = await Lecture.findById(lecture._id);
    assert.equal(stored.teacherId.toString(), owner._id.toString());
    assert.equal(stored.lectureName, 'Physics');
    assert.equal(stored.status, 'scheduled');
    assert.equal(stored.presentStudents, 0);
  });

  test('owner can update allowed fields on a scheduled lecture', async () => {
    const { lecture } = await lectureAndSession('scheduled');
    const response = await request(`/api/lectures/${lecture._id}`, { method: 'PUT', body: { lectureName: 'Mechanics' } });
    assert.equal(response.status, 200);
    const stored = await Lecture.findById(lecture._id);
    assert.equal(stored.lectureName, 'Mechanics');
    assert.equal(stored.teacherId.toString(), owner._id.toString());
  });

  test('active and completed lectures cannot be updated', async () => {
    const { lecture } = await lectureAndSession();
    for (const status of ['active', 'completed']) {
      await Lecture.updateOne({ _id: lecture._id }, { $set: { status } });
      const response = await request(`/api/lectures/${lecture._id}`, { method: 'PUT', body: { lectureName: 'Changed' } });
      assert.equal(response.status, 400);
      assert.equal((await Lecture.findById(lecture._id)).lectureName, 'Physics');
    }
  });

  test('stopping QR completes both the session and lecture', async () => {
    const { lecture, session } = await lectureAndSession();
    const response = await request(`/api/qr/stop/${session.sessionId}`, { method: 'POST' });
    assert.equal(response.status, 200);
    assert.equal((await QRSession.findById(session._id)).isActive, false);
    const storedLecture = await Lecture.findById(lecture._id);
    assert.equal(storedLecture.qrSessionActive, false);
    assert.equal(storedLecture.status, 'completed');
  });

  test('failed lecture completion rolls back session deactivation', async t => {
    t.mock.method(console, 'error', () => {});
    const { lecture, session } = await lectureAndSession();
    await mongoose.connection.db.command({ collMod: Lecture.collection.name,
      validator: { status: { $ne: 'completed' } }, validationLevel: 'strict' });
    try {
      const response = await request(`/api/qr/stop/${session.sessionId}`, { method: 'POST' });
      assert.equal(response.status, 500);
      assert.equal((await QRSession.findById(session._id)).isActive, true);
      assert.equal((await Lecture.findById(lecture._id)).status, 'active');
    } finally {
      await mongoose.connection.db.command({ collMod: Lecture.collection.name, validator: {} });
    }
  });

  test('authentication does not log credentials, claims or user identity', async t => {
    const captured = [];
    t.mock.method(console, 'log', (...values) => captured.push(values.join(' ')));
    const response = await request('/api/auth/profile');
    assert.equal(response.status, 200);
    const output = captured.join('\n');
    assert.equal(output.includes(tokenFor(owner)), false);
    assert.equal(output.includes(owner.name), false);
    assert.equal(output.includes(owner._id.toString()), false);
  });

  test('registration validation does not echo a rejected password', async () => {
    const response = await request('/api/auth/register', { method: 'POST', body: {
      name: 'Test Student', email: 'student@example.com', employeeId: 'S001', password: 'x!7',
      role: 'student', department: 'Science', class: 'BSc', section: 'A',
    } });
    assert.equal(response.status, 400);
    assert.equal(JSON.stringify(response.body).includes('x!7'), false);
    assert.ok(response.body.errors.some(error => error.field === 'password'));
  });
});
