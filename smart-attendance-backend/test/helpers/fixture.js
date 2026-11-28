import { once } from 'node:events';
import { before, beforeEach, after } from 'node:test';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { createApp } from '../../app.js';
import { User, Lecture, Attendance, QRSession } from '../../models/index.js';

export function fixtures({ overrides = false } = {}) {
  const state = {};
  const previous = Object.fromEntries(['JWT_SECRET', 'QR_ACTIVE_KEY_ID', 'QR_SIGNING_KEYS'].map(k => [k, process.env[k]]));
  before(async () => {
    process.env.JWT_SECRET = 'synthetic-integration-secret';
    process.env.QR_ACTIVE_KEY_ID = 'fixture_a';
    process.env.QR_SIGNING_KEYS = JSON.stringify({ fixture_a: '11'.repeat(32), fixture_b: '22'.repeat(32) });
    state.replica = await MongoMemoryReplSet.create({
      binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await mongoose.connect(state.replica.getUri(), { autoIndex: false, monitorCommands: true });
    await mongoose.connection.db.createCollection('attendanceaudits');
    await Attendance.createIndexes();
    await QRSession.collection.createIndex({ sessionId: 1 }, { unique: true });
    await QRSession.collection.createIndex({ lectureId: 1 }, { name: 'qr_one_active_lecture', unique: true, partialFilterExpression: { isActive: true } });
    const base = { department: 'Science', password: 'synthetic-password' };
    [state.teacher, state.otherTeacher, state.student, state.otherStudent, state.foreignStudent] = await User.create([
      { role: 'teacher', name: 'Teacher', employeeId: 'T001', email: 'teacher@example.com' },
      { role: 'teacher', name: 'Other Teacher', employeeId: 'T002', email: 'otherteacher@example.com' },
      { role: 'student', name: 'Student', employeeId: 'S001', email: 'student@example.com', class: 'BSc', section: 'A' },
      { role: 'student', name: 'Other Student', employeeId: 'S002', email: 'other@example.com', class: 'BSc', section: 'A' },
      { role: 'student', name: 'Foreign Student', employeeId: 'S003', email: 'foreign@example.com', class: 'BSc', section: 'B' },
    ].map(user => ({ ...base, ...user })));
    state.app = createApp({ ATTENDANCE_OVERRIDES_ENABLED: overrides ? 'true' : 'false' });
    state.server = state.app.listen(0, '127.0.0.1');
    await once(state.server, 'listening');
    state.url = `http://127.0.0.1:${state.server.address().port}`;
  });
  beforeEach(async () => {
    await Promise.all([Attendance.deleteMany({}), QRSession.deleteMany({}), Lecture.deleteMany({}),
      mongoose.connection.collection('sessionevidences').deleteMany({})]);
    await mongoose.connection.collection('attendanceaudits').deleteMany({});
  });
  after(async () => {
    if (state.server) await new Promise(resolve => state.server.close(resolve));
    await mongoose.disconnect();
    if (state.replica) await state.replica.stop();
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });
  state.request = async (path, { user = state.teacher, method = 'GET', body } = {}) => {
    const response = await fetch(state.url + path, { method,
      headers: { Authorization: `Bearer ${jwt.sign({ userId: user._id }, process.env.JWT_SECRET)}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };
  state.lecture = (changes = {}) => Lecture.create({ lectureNumber: '1', lectureName: 'Physics', subject: 'Physics',
    class: 'BSc', section: 'A', department: 'Science', teacherId: state.teacher._id, teacherName: state.teacher.name,
    date: new Date('2026-11-28T00:00:00Z'), startTime: '09:00', endTime: '10:00', ...changes });
  return state;
}
