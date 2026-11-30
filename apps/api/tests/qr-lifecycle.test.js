import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import mongoose from 'mongoose';
import { Attendance, Lecture, QRSession, User } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';
import { reconcileExpiredSessions } from '../src/utils/sessionLifecycle.js';

describe('signed QR lifecycle and frozen roster', { concurrency: false }, () => {
  const f = fixtures({ failpoints: true });
  const start = lecture => f.request(`/api/lectures/${lecture._id}/start-qr`, { method: 'POST' });
  const mark = (qrData, user = f.student) => f.request('/api/attendance/mark', { user, method: 'POST', body: { qrData } });
  const evidence = id => mongoose.connection.collection('sessionevidences').findOne({ _id: id });

  test('new session pins HMAC key/policy, freezes roster and derives a reloadable image', async () => {
    const lecture = await f.lecture();
    const result = await start(lecture);
    assert.equal(result.status, 200);
    const scan = JSON.parse(result.body.data.qrData);
    assert.equal(scan.protocol, 'hmac-v1');
    assert.equal(scan.keyId, 'fixture_a');
    assert.match(scan.token, /^[0-9a-f]{64}$/);
    const stored = await Lecture.findById(lecture._id);
    assert.deepEqual(stored.roster.map(row => row.studentId.toString()).sort(), [f.student.id, f.otherStudent.id].sort());
    assert.equal(stored.totalStudents, 2);
    assert.ok(await evidence(scan.sessionId));
    const status = await f.request(`/api/qr/status/${scan.sessionId}`);
    assert.equal(status.status, 200);
    assert.match(status.body.data.qrCodeDataURL, /^data:image\/png;base64,/);
    assert.equal(JSON.parse(status.body.data.qrData).sessionId, scan.sessionId);
    assert.equal((await QRSession.findOne({ sessionId: scan.sessionId })).currentToken, undefined);
  });

  test('parallel starts return the same active session without duplicate rows', async () => {
    const lecture = await f.lecture();
    const responses = await Promise.all(Array.from({ length: 8 }, () => start(lecture)));
    assert.ok(responses.every(result => result.status === 200));
    assert.equal(new Set(responses.map(result => result.body.data.sessionId)).size, 1);
    assert.equal(await QRSession.countDocuments({ isActive: true }), 1);
    assert.equal(await mongoose.connection.collection('sessionevidences').countDocuments(), 1);
  });

  test('QR start and stop send bounded commit commands to MongoDB', async () => {
    const client = mongoose.connection.getClient();
    const commits = [];
    const track = event => { if (event.commandName === 'commitTransaction') commits.push(event.command); };
    client.on('commandStarted', track);
    try {
      const started = await start(await f.lecture());
      assert.equal(started.status, 200);
      assert.equal((await f.request(`/api/qr/stop/${started.body.data.sessionId}`, { method: 'POST' })).status, 200);
      assert.equal(commits.length, 2);
      assert.ok(commits.every(command => command.maxTimeMS > 0 && command.maxTimeMS <= 3000),
        'lifecycle commits must carry a server execution limit');
    } finally { client.off('commandStarted', track); }
  });

  test('an uncertain Stop commit returns review guidance instead of a generic error or blind retry', async t => {
    t.mock.method(console, 'error', () => {});
    const started = await start(await f.lecture());
    assert.equal(started.status, 200);
    // Commit error 91 invalidates the application's pool/topology. Keep fault
    // cleanup on an independent client so it can disable the failpoint reliably.
    const adminClient = new mongoose.mongo.MongoClient(f.replica.getUri(), {
      serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000, socketTimeoutMS: 8000,
    });
    const client = mongoose.connection.getClient();
    let transactionSession;
    const track = event => { if (event.commandName === 'commitTransaction') transactionSession = event.command.lsid; };
    try {
      await adminClient.connect();
      const admin = adminClient.db('admin');
      client.on('commandStarted', track);
      try {
        await admin.command({ configureFailPoint: 'failCommand', mode: { times: 6 },
          data: { failCommands: ['commitTransaction'], errorCode: 91, errorLabels: ['UnknownTransactionCommitResult'] } });
        const response = await f.request(`/api/qr/stop/${started.body.data.sessionId}`, { method: 'POST' });
        assert.equal(response.status, 503);
        assert.equal(response.body.code, 'TRANSACTION_UNCERTAIN');
        assert.match(response.body.message, /Check the result before retrying/);
        assert.doesNotMatch(JSON.stringify(response.body), /Mongo|WriteConcern|lsid|codeName/);
      } finally {
        client.off('commandStarted', track);
        await admin.command({ configureFailPoint: 'failCommand', mode: 'off' });
        // Release only this owned synthetic transaction before fixture cleanup.
        if (transactionSession) await admin.command({ killSessions: [transactionSession] });
      }
    } finally { await adminClient.close(); }
  });

  test('failed start rolls back session, evidence and lecture state', async t => {
    t.mock.method(console, 'error', () => {});
    const lecture = await f.lecture();
    await mongoose.connection.db.command({ collMod: 'lectures', validator: { status: { $ne: 'active' } }, validationLevel: 'strict' });
    try {
      assert.equal((await start(lecture)).status, 500);
      assert.equal(await QRSession.countDocuments(), 0);
      assert.equal(await mongoose.connection.collection('sessionevidences').countDocuments(), 0);
      assert.equal((await Lecture.findById(lecture._id)).status, 'scheduled');
    } finally { await mongoose.connection.db.command({ collMod: 'lectures', validator: {} }); }
  });

  test('display refresh and status make no business-state writes and keep the pinned signing key', async () => {
    const initial = await start(await f.lecture());
    const sessionId = initial.body.data.sessionId;
    process.env.QR_ACTIVE_KEY_ID = 'fixture_b';
    const writes = [];
    const client = mongoose.connection.getClient();
    const track = event => { if (['insert', 'update', 'delete', 'findAndModify'].includes(event.commandName) &&
      event.command[event.commandName] !== 'requestcounters') writes.push(event.commandName); };
    client.on('commandStarted', track);
    try {
      for (const [path, method] of [['refresh', 'POST'], ['status', 'GET']]) {
        const response = await f.request(`/api/qr/${path}/${sessionId}`, { method });
        assert.equal(response.status, 200);
        assert.equal(JSON.parse(response.body.data.qrData).keyId, 'fixture_a');
        assert.equal(response.body.data.endTime, initial.body.data.endTime);
        assert.equal(response.body.data.isActive, true);
      }
      assert.deepEqual(writes, []);
    } finally { client.off('commandStarted', track); process.env.QR_ACTIVE_KEY_ID = 'fixture_a'; }
  });

  test('frozen membership survives a class move and excludes a later join without exposing the roster', async () => {
    const lecture = await f.lecture();
    const started = await start(lecture);
    await User.updateOne({ _id: f.student._id }, { section: 'B' });
    await User.updateOne({ _id: f.foreignStudent._id }, { section: 'A' });
    try {
      const result = await mark(started.body.data.qrData);
      assert.equal(result.status, 200);
      const row = await Attendance.findOne();
      assert.equal(row.qrProtocol, 'hmac-v1');
      assert.equal(row.qrKeyId, 'fixture_a');
      assert.ok(Number.isInteger(row.qrSlot));
      assert.equal((await mark(started.body.data.qrData, f.foreignStudent)).status, 403);
      const dto = await f.request(`/api/lectures/${lecture._id}`, { user: f.student });
      assert.equal(dto.status, 200);
      assert.equal('roster' in dto.body.data.lecture, false);
    } finally {
      await User.updateOne({ _id: f.student._id }, { section: 'A' });
      await User.updateOne({ _id: f.foreignStudent._id }, { section: 'B' });
    }
  });

  test('refresh distinguishes a temporary storage failure from a confirmed ended session', async t => {
    const started = await start(await f.lecture());
    const sessionId = started.body.data.sessionId;
    t.mock.method(console, 'error', () => {});
    const lookup = t.mock.method(QRSession, 'findOne', () => { throw new Error('synthetic storage failure'); });
    const failed = await f.request(`/api/qr/refresh/${sessionId}`, { method: 'POST' });
    assert.equal(failed.status, 503);
    assert.equal(failed.body.message, 'QR refresh temporarily unavailable. Please retry.');
    assert.equal(JSON.stringify(failed.body).includes('synthetic storage failure'), false);
    lookup.mock.restore();
    assert.equal((await f.request(`/api/qr/stop/${sessionId}`, { method: 'POST' })).status, 200);
    assert.equal((await f.request(`/api/qr/refresh/${sessionId}`, { method: 'POST' })).status, 400);
  });

  test('HMAC scans retain the single-insert guarantee and reject the wrong session binding', async () => {
    const started = await start(await f.lecture());
    const scan = JSON.parse(started.body.data.qrData);
    const wrong = { ...scan, token: '0'.repeat(64) };
    assert.equal((await mark(JSON.stringify(wrong))).status, 400);
    const writes = [];
    const client = mongoose.connection.getClient();
    const track = event => { if (['insert', 'update', 'delete', 'findAndModify'].includes(event.commandName) &&
      event.command[event.commandName] !== 'requestcounters') writes.push(event.command); };
    client.on('commandStarted', track);
    try { assert.equal((await mark(started.body.data.qrData)).status, 200); }
    finally { client.off('commandStarted', track); }
    assert.equal(writes.length, 1);
    assert.equal(writes[0].insert, 'attendances');
  });

  test('Stop is idempotent and terminal evidence survives QR payload cleanup', async () => {
    const lecture = await f.lecture();
    const started = await start(lecture);
    const { sessionId, qrData } = started.body.data;
    assert.equal((await mark(qrData)).status, 200);
    assert.equal((await f.request(`/api/qr/stop/${sessionId}`, { method: 'POST' })).status, 200);
    const terminal = await evidence(sessionId);
    assert.ok(terminal?.stoppedAt instanceof Date);
    assert.equal('token' in terminal, false);
    await QRSession.deleteOne({ sessionId });
    assert.equal((await f.request(`/api/qr/stop/${sessionId}`, { method: 'POST' })).status, 200);
    assert.equal((await evidence(sessionId)).stoppedAt.getTime(), terminal.stoppedAt.getTime());
    assert.equal((await mark(qrData)).body.alreadyMarked, true);
    assert.equal((await mark(qrData, f.otherStudent)).status, 400);
    assert.equal((await start(lecture)).status, 409);
  });

  test('a scan validated before Stop may finish saving afterward under the approved policy', async t => {
    const started = await start(await f.lecture());
    const create = Attendance.create.bind(Attendance);
    let terminal;
    t.mock.method(Attendance, 'create', async (...args) => {
      assert.equal((await f.request(`/api/qr/stop/${started.body.data.sessionId}`, { method: 'POST' })).status, 200);
      terminal = await evidence(started.body.data.sessionId);
      return create(...args);
    });
    const result = await mark(started.body.data.qrData);
    assert.equal(result.status, 200);
    assert.ok(new Date(result.body.data.attendance.acceptedAt) <= terminal.stoppedAt);
    assert.ok(new Date(result.body.data.attendance.createdAt) >= terminal.stoppedAt);
  });

  test('expired session is completed consistently and cannot reopen the lecture', async () => {
    const lecture = await f.lecture();
    const initial = await start(lecture);
    await QRSession.updateOne({ sessionId: initial.body.data.sessionId }, { endTime: new Date(Date.now() - 1) });
    assert.equal((await start(lecture)).status, 409);
    assert.equal((await Lecture.findById(lecture._id)).status, 'completed');
    assert.equal((await QRSession.findOne()).isActive, false);
    assert.equal((await evidence(initial.body.data.sessionId)).endedReason, 'expired');
  });

  test('reconciliation closes an expired lecture even after QR payload TTL cleanup', async () => {
    const lecture = await f.lecture();
    const result = await start(lecture);
    const sessionId = result.body.data.sessionId;
    await QRSession.deleteOne({ sessionId });
    await mongoose.connection.collection('sessionevidences').updateOne({ _id: sessionId }, { $set: { expiresAt: new Date(0) } });
    assert.equal(await reconcileExpiredSessions(), 1);
    assert.equal((await Lecture.findById(lecture._id)).status, 'completed');
    assert.equal((await evidence(sessionId)).endedReason, 'expired');
    assert.equal(await reconcileExpiredSessions(), 0);
  });

  test('completed lecture deletion preserves attendance and frozen roster history', async () => {
    const lecture = await f.lecture();
    const started = await start(lecture);
    await mark(started.body.data.qrData);
    await f.request(`/api/qr/stop/${started.body.data.sessionId}`, { method: 'POST' });
    assert.equal((await f.request(`/api/lectures/${lecture._id}`, { method: 'DELETE' })).status, 200);
    const stored = await Lecture.findById(lecture._id);
    assert.ok(stored?.deletedAt instanceof Date);
    assert.equal(stored.status, 'completed');
    assert.equal(await Attendance.countDocuments({ lectureId: lecture._id }), 1);
  });
});
