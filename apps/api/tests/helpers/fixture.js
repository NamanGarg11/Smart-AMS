import { once } from 'node:events';
import { before, beforeEach, after } from 'node:test';
import { browserClient } from './browser-client.js';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { createApp } from '../../src/app.js';
import { User, Lecture, Attendance, QRSession } from '../../src/models/index.js';
import connectDB from '../../src/config/database.js';

export function fixtures({ overrides = false, failpoints = false, readConcern } = {}) {
  const state = {};
  const previous = Object.fromEntries(['QR_ACTIVE_KEY_ID', 'QR_SIGNING_KEYS'].map(k => [k, process.env[k]]));
  before(async () => {
    process.env.QR_ACTIVE_KEY_ID = 'fixture_a';
    process.env.QR_SIGNING_KEYS = JSON.stringify({ fixture_a: '11'.repeat(32), fixture_b: '22'.repeat(32) });
    state.replica = await MongoMemoryReplSet.create({
      binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger', args: failpoints ? ['--setParameter', 'enableTestCommands=1'] : [] },
    });
    await connectDB(state.replica.getUri() + '&monitorCommands=true' +
      (readConcern ? '&readConcernLevel=' + encodeURIComponent(readConcern) : ''));
    await mongoose.connection.db.createCollection('attendanceaudits');
    await Attendance.createIndexes();
    await Lecture.createIndexes();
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
    state.clients = new Map();
    for (const user of [state.teacher, state.otherTeacher, state.student, state.otherStudent, state.foreignStudent]) {
      state.clients.set(user.id, await browserClient(state.url, user.email, 'synthetic-password'));
    }
  });
  beforeEach(async () => {
    await mongoose.connection.collection('requestcounters').deleteMany({});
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
    return state.clients.get(user.id).request(path, { method, body });
  };
  let lectureSequence = 0;
  state.lecture = (changes = {}) => Lecture.create({ lectureNumber: String(++lectureSequence), lectureName: 'Physics', subject: 'Physics',
    class: 'BSc', section: 'A', department: 'Science', teacherId: state.teacher._id, teacherName: state.teacher.name,
    date: new Date('2026-11-28T00:00:00Z'), startTime: '09:00', endTime: '10:00', ...changes });
  return state;
}
