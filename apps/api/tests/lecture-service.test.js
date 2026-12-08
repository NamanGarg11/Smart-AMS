import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import connectDB from '../src/config/database.js';
import { Lecture, User, QRSession } from '../src/models/index.js';
import SessionEvidence from '../src/models/SessionEvidence.js';

import * as service from '../src/services/lectureService.ts';

const body = (changes = {}) => ({ lectureNumber: '1', lectureName: 'Physics', subject: 'Science',
  class: 'BSc', section: 'A', date: '2026-12-01', startTime: '09:00', endTime: '10:00', ...changes });

describe('lecture service with owned MongoDB and no HTTP server', { concurrency: false }, () => {
  let replica, teacher, otherTeacher, student;
  const keys = ['QR_ACTIVE_KEY_ID', 'QR_SIGNING_KEYS'];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  before(async () => {
    process.env.QR_ACTIVE_KEY_ID = 'synthetic';
    process.env.QR_SIGNING_KEYS = JSON.stringify({ synthetic: '11'.repeat(32) });
    replica = await MongoMemoryReplSet.create({ binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await connectDB(replica.getUri());
    await Lecture.createIndexes();
    await QRSession.createIndexes();
    await SessionEvidence.createIndexes();
    [teacher, otherTeacher, student] = (await User.create([
      { role: 'teacher', name: 'Teacher', employeeId: 'T001', email: 'teacher@example.com' },
      { role: 'teacher', name: 'Other Teacher', employeeId: 'T002', email: 'other@example.com' },
      { role: 'student', name: 'Student', employeeId: 'S001', email: 'student@example.com', class: 'BSc', section: 'A' },
    ].map(user => ({ ...user, department: 'Science', password: 'Synthetic123' })))).map(user => user.toObject());
  });
  beforeEach(async () => { await SessionEvidence.deleteMany({}); await QRSession.deleteMany({}); await Lecture.deleteMany({}); });
  after(async () => {
    try { await mongoose.disconnect(); } finally { if (replica) await replica.stop(); }
    for (const key of keys) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
  });
  const create = (changes = {}) => service.createLecture({ actor: teacher, body: body(changes) });

  test('foreign owners and ineligible students cannot read or mutate lectures; deletion retains identity', async () => {
    await assert.rejects(service.createLecture({ actor: student, body: body() }), { status: 403 });
    const row = await create();
    assert.deepEqual([row.qrSessionActive, row.qrSessionStartTime, row.qrSessionEndTime, row.totalStudents,
      row.presentStudents, row.absentStudents, row.attendanceRevision, row.__v], [false, null, null, 0, 0, 0, 0, 0]);
    assert.ok(row.createdAt instanceof Date); assert.ok(row.updatedAt instanceof Date);
    assert.equal('identityDay' in row, false); assert.equal('roster' in row, false);
    for (const operation of ['getLecture', 'updateLecture', 'deleteLecture']) {
      await assert.rejects(service[operation]({ actor: otherTeacher, lectureId: row._id, body: { subject: 'Math' } }), { status: 403 });
    }
    await assert.rejects(service.getLecture({ actor: { ...student, section: 'B' }, lectureId: row._id }), { status: 403 });
    await service.deleteLecture({ actor: teacher, lectureId: row._id });
    assert.ok((await Lecture.findById(row._id)).deletedAt);
    assert.equal((await Lecture.findById(row._id)).status, 'cancelled');
    await assert.rejects(service.getLecture({ actor: teacher, lectureId: row._id }), { status: 404 });
    await assert.rejects(create(), { status: 400 });
  });

  test('concurrent same-day lecture creation has one winner under the identity index', async () => {
    const results = await Promise.allSettled([create(), create()]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    const error = results.find(result => result.status === 'rejected').reason;
    assert.ok(error.status === 400 || error.code === 11000);
    assert.equal(await Lecture.countDocuments(), 1);
    const row = await Lecture.findOne();
    const second = await create({ lectureNumber: '2' });
    await assert.rejects(service.updateLecture({ actor: teacher, lectureId: second._id, body: { lectureNumber: '1' } }), { code: 11000 });
    assert.equal((await Lecture.findById(second._id)).lectureNumber, '2');
    assert.equal(row.identityDay, '2026-12-01');
  });

  test('update validation preserves the stored time range and active/completed guards', async () => {
    const row = await create();
    await assert.rejects(service.updateLecture({ actor: teacher, lectureId: row._id, body: { startTime: '10:00' } }),
      { status: 400, message: 'End time must be later than start time' });
    await assert.rejects(service.updateLecture({ actor: teacher, lectureId: row._id, body: { status: 'active' } }),
      error => error.status === 400 && error.errors[0].field === 'body');
    for (const status of ['active', 'completed']) {
      await Lecture.updateOne({ _id: row._id }, { status });
      await assert.rejects(service.updateLecture({ actor: teacher, lectureId: row._id, body: { subject: 'Math' } }), { status: 400 });
    }
    await Lecture.updateOne({ _id: row._id }, { status: 'active' });
    await assert.rejects(service.deleteLecture({ actor: teacher, lectureId: row._id }), { status: 400 });
    assert.equal((await Lecture.findById(row._id)).subject, 'Science');
  });

  test('session start freezes eligibility, reuses the session, and projects private rosters out of reads', async () => {
    const row = await create();
    await assert.rejects(service.startLectureSession({ lectureId: row._id, actorId: otherTeacher._id }), { status: 403 });
    const started = await service.startLectureSession({ lectureId: row._id, actorId: teacher._id });
    assert.equal(started.reused, false);
    assert.equal(started.data.duration, 60000);
    assert.equal((await service.startLectureSession({ lectureId: row._id, actorId: teacher._id })).reused, true);
    const moved = { ...student, section: 'B' };
    const read = await service.getLecture({ actor: moved, lectureId: row._id.toString().toUpperCase() });
    assert.equal(read.rosterCoverage, 'frozen');
    assert.equal(read.totalStudents, 1);
    assert.equal('roster' in read, false);
    assert.equal((await service.listStudentLectures({ actor: moved, query: {} })).pagination.total, 1);
    assert.deepEqual((await service.listTeacherLectures({ actorId: teacher._id, query: {} })).summary,
      { totalLectures: 1, activeSessions: 1 });
  });

  test('evidence insertion failure rolls back lecture activation, frozen roster and QR allocation', async () => {
    const row = await create();
    await mongoose.connection.db.command({ collMod: 'sessionevidences', validator: { protocol: { $eq: 'impossible' } }, validationLevel: 'strict' });
    try {
      await assert.rejects(service.startLectureSession({ lectureId: row._id, actorId: teacher._id }), { code: 121 });
      const stored = await Lecture.findById(row._id);
      assert.equal(stored.status, 'scheduled');
      assert.equal(stored.rosterFrozenAt, undefined);
      assert.equal(stored.activeQrSessionId, undefined);
      assert.equal(await QRSession.countDocuments(), 0);
      assert.equal(await SessionEvidence.countDocuments(), 0);
    } finally { await mongoose.connection.db.command({ collMod: 'sessionevidences', validator: {} }); }
  });
});
