import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import connectDB from '../src/config/database.js';
import { createApp } from '../src/app.js';
import { User } from '../src/models/index.js';
import AuthSession from '../src/models/AuthSession.js';
import AuthAttempt from '../src/models/AuthAttempt.js';
import { issueSession } from '../src/utils/browserSessions.js';
import { registerAccount } from '../src/services/authService.ts';

import * as invitations from '../src/services/teacherInvitationService.ts';
const claims = (changes = {}) => ({ email: 'invited@example.com', employeeId: 'T900', department: 'Science',
  issuerIdentity: 'Synthetic Registrar', lifetimeHours: 24, ...changes });
const body = (changes = {}) => ({ name: 'Synthetic Teacher', email: 'invited@example.com', employeeId: 'T900',
  department: 'Science', password: 'Synthetic123', role: 'teacher', ...changes });
const denied = { status: 403, message: 'Teacher accounts are institution-managed. Contact your institution' };

test('invitation preparation canonicalizes identity and generates a hash-only bounded one-time credential', () => {
  const { token, record } = invitations.prepareTeacherInvitation(claims({ email: ' First.Last+tag@googlemail.com ' }), new Date('2026-12-07T00:00:00Z'));
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(record._id, createHash('sha256').update(token).digest('hex'));
  assert.equal(record.email, 'firstlast@gmail.com');
  assert.equal(record.role, undefined);
  assert.equal(record.issuerIdentity, 'Synthetic Registrar');
  assert.equal(record.expiresAt.toISOString(), '2026-12-08T00:00:00.000Z');
  assert.equal(JSON.stringify(record).includes(token), false);
  for (const changes of [{ email: false }, { email: 'not-an-email' }, { employeeId: 'invalid id' },
    { department: '' }, { issuerIdentity: '' }, { lifetimeHours: 0 }, { lifetimeHours: 169 }, { lifetimeHours: 1.5 }]) {
    assert.throws(() => invitations.prepareTeacherInvitation(claims(changes)));
  }
});

test('issuer and model both accept long TLDs and plus-addressing and reject malformed or oversized email', async () => {
  for (const email of ['teacher@example.education', 'teacher+science@example.edu']) {
    const prepared = invitations.prepareTeacherInvitation(claims({ email }));
    assert.equal(prepared.record.email, email);
    await new User(body({ email })).validate();
  }
  for (const email of ['invalid', 'teacher@', 'teacher@@example.edu', 'teacher@example..edu',
    'x'.repeat(65) + '@example.edu', 'a@' + 'b'.repeat(63) + '.' + 'c'.repeat(63) + '.' + 'd'.repeat(63) + '.' + 'e'.repeat(63)]) {
    assert.throws(() => invitations.prepareTeacherInvitation(claims({ email })));
    await assert.rejects(new User(body({ email })).validate(), { name: 'ValidationError' });
  }
});

describe('teacher invitation acceptance on owned MongoDB and HTTP', { concurrency: false }, () => {
  let replica, server, app, url;
  before(async () => {
    replica = await MongoMemoryReplSet.create({ binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await connectDB(replica.getUri());
    await User.createIndexes(); await AuthSession.createIndexes();
    await mongoose.connection.db.createCollection('teacherinvitations');
    app = createApp({ TEACHER_INVITES_ENABLED: 'true' });
    server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    url = `http://127.0.0.1:${server.address().port}`;
  });
  beforeEach(async () => {
    await User.deleteMany({}); await AuthSession.deleteMany({}); await AuthAttempt.deleteMany({});
    await mongoose.connection.collection('teacherinvitations').deleteMany({});
    await mongoose.connection.collection('requestcounters').deleteMany({});
  });
  after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    try { await mongoose.disconnect(); } finally { if (replica) await replica.stop(); }
  });
  const invite = async (changes = {}) => {
    const prepared = invitations.prepareTeacherInvitation(claims(changes));
    await mongoose.connection.collection('teacherinvitations').insertOne(prepared.record);
    return prepared;
  };
  const request = async (submitted, previous) => {
    previous ??= await issueSession();
    const response = await fetch(url + '/api/auth/register', { method: 'POST',
      headers: { Origin: 'http://127.0.0.1:3000', Cookie: 'attendance_session=' + previous.token,
        'X-CSRF-Token': previous.csrfToken, 'Content-Type': 'application/json' }, body: JSON.stringify(submitted) });
    return { response, result: await response.json(), previous };
  };

  test('feature-off and missing tokens preserve teacher policy while ordinary student registration is unchanged', async () => {
    const { token } = await invite();
    app.locals.features.teacherInvites = false;
    try {
      const rejected = await request(body({ inviteToken: token }));
      assert.equal(rejected.response.status, 403); assert.equal(rejected.result.message, denied.message);
    } finally { app.locals.features.teacherInvites = true; }
    assert.equal((await request(body())).response.status, 403);
    const student = await request(body({ role: 'student', class: 'BSc', section: 'A', inviteToken: token }));
    assert.equal(student.response.status, 201); assert.equal(student.result.data.user.role, 'student');
    assert.equal((await mongoose.connection.collection('teacherinvitations').findOne()).consumedAt, undefined);
  });

  test('normalized acceptance pins invitation claims, rotates the session and exposes only public teacher fields', async () => {
    const { token, record } = await invite({ email: ' First.Last+tag@googlemail.com ' });
    const { response, result, previous } = await request(body({ email: 'first.last@gmail.com', employeeId: ' T900 ',
      department: ' Science ', inviteToken: token, issuerIdentity: 'Attacker', sessionVersion: 900, isActive: false,
      class: 'Injected', section: 'B' }));
    assert.equal(response.status, 201);
    assert.deepEqual(Object.keys(result.data.user).sort(), ['createdAt', 'department', 'email', 'employeeId', 'id', 'name', 'profileImage', 'role']);
    assert.equal(result.data.user.email, 'firstlast@gmail.com');
    assert.equal(result.data.user.role, 'teacher'); assert.equal(result.data.user.department, 'Science');
    const user = await User.findById(result.data.user.id);
    assert.equal(user.sessionVersion, 0); assert.equal(user.isActive, true); assert.equal(user.class, undefined);
    assert.ok(await user.comparePassword('Synthetic123'));
    const stored = await mongoose.connection.collection('teacherinvitations').findOne({ _id: record._id });
    assert.ok(stored.consumedAt instanceof Date); assert.equal(stored.consumedBy.toString(), user.id);
    assert.ok((await AuthSession.findById(previous.record._id)).revokedAt);
    assert.equal(await AuthSession.countDocuments({ userId: user._id, revokedAt: null }), 1);
    assert.equal(response.headers.get('set-cookie').includes(token), false);
    assert.equal((await request(body({ email: 'firstlast@gmail.com', inviteToken: token }))).response.status, 403);
  });

  test('invalid, mismatched, expired and exhausted-quota invitations fail generically without consuming or allocating an account', async () => {
    const { token, record } = await invite();
    for (const changes of [{ inviteToken: '?' }, { inviteToken: 'A'.repeat(43) }, { inviteToken: token, email: 'foreign@example.com' },
      { inviteToken: token, employeeId: 'T999' }, { inviteToken: token, department: 'Foreign' }]) {
      const { response, result, previous } = await request(body(changes));
      assert.equal(response.status, 403); assert.deepEqual(result, { success: false, message: denied.message });
      assert.equal((await AuthSession.findById(previous.record._id)).revokedAt, undefined);
    }
    await mongoose.connection.collection('teacherinvitations').updateOne({ _id: record._id }, { $set: { expiresAt: new Date(0) } });
    assert.equal((await request(body({ inviteToken: token }))).response.status, 403);
    await mongoose.connection.collection('teacherinvitations').updateOne({ _id: record._id }, { $set: { expiresAt: new Date(Date.now() + 60000) } });
    await AuthAttempt.updateMany({}, { $set: { count: 100 } });
    const quota = await request(body({ inviteToken: token }));
    assert.equal(quota.response.status, 403); assert.deepEqual(quota.result, { success: false, message: denied.message });
    assert.equal(await User.countDocuments(), 0);
    assert.equal((await mongoose.connection.collection('teacherinvitations').findOne()).consumedAt, undefined);
  });

  test('two simultaneous acceptances create one account and exactly one authenticated session', async () => {
    const { token } = await invite();
    const attempts = await Promise.all([request(body({ inviteToken: token })), request(body({ inviteToken: token }))]);
    assert.deepEqual(attempts.map(result => result.response.status).sort(), [201, 403]);
    assert.equal(await User.countDocuments(), 1);
    assert.equal(await AuthSession.countDocuments({ userId: { $ne: null } }), 1);
    assert.equal(await mongoose.connection.collection('teacherinvitations').countDocuments({ consumedAt: { $type: 'date' } }), 1);
  });

  test('session insertion failure rolls invitation consumption, account creation and rotation back together', async () => {
    const { token } = await invite();
    const previous = await issueSession();
    await mongoose.connection.db.command({ collMod: 'authsessions', validator: { userId: { $eq: null } }, validationLevel: 'strict' });
    try {
      await assert.rejects(registerAccount({ body: body({ inviteToken: token }), previousSession: previous, teacherInvitesEnabled: true }), { code: 121 });
      assert.equal(await User.countDocuments(), 0);
      assert.equal((await mongoose.connection.collection('teacherinvitations').findOne()).consumedAt, undefined);
      assert.equal((await AuthSession.findById(previous.record._id)).revokedAt, undefined);
      assert.equal(await AuthSession.countDocuments(), 1);
    } finally { await mongoose.connection.db.command({ collMod: 'authsessions', validator: {} }); }
  });

  test('an existing account collision is a generic refusal and preserves the unused invitation', async () => {
    const existing = await User.create({ ...body(), role: 'student', class: 'BSc', section: 'A' });
    const { token } = await invite();
    const result = await request(body({ inviteToken: token }));
    assert.equal(result.response.status, 403); assert.deepEqual(result.result, { success: false, message: denied.message });
    assert.equal(await User.countDocuments(), 1); assert.equal((await User.findById(existing._id)).role, 'student');
    assert.equal((await mongoose.connection.collection('teacherinvitations').findOne()).consumedAt, undefined);
    assert.equal(await AuthSession.countDocuments({ userId: { $ne: null } }), 0);
  });

  test('real activation accepts long TLDs and plus-addressing while normalized student aliases remain unique', async () => {
    for (const [email, employeeId] of [['teacher@example.education', 'T901'], ['teacher+science@example.edu', 'T902']]) {
      const { token } = await invite({ email, employeeId });
      const accepted = await request(body({ email, employeeId, inviteToken: token }));
      assert.equal(accepted.response.status, 201);
      assert.equal(accepted.result.data.user.email, email);
      assert.equal((await User.findById(accepted.result.data.user.id)).email, email);
    }
    const first = await request(body({ role: 'student', email: 'First.Last+science@googlemail.com', employeeId: 'S901', class: 'BSc', section: 'A' }));
    assert.equal(first.response.status, 201); assert.equal(first.result.data.user.email, 'firstlast@gmail.com');
    const duplicate = await request(body({ role: 'student', email: 'first.last@gmail.com', employeeId: 'S902', class: 'BSc', section: 'A' }));
    assert.equal(duplicate.response.status, 400); assert.equal(duplicate.result.message, 'Account already exists');
    const aliasInvitation = await invite({ email: 'first.last+teacher@googlemail.com', employeeId: 'S901' });
    const teacherCollision = await request(body({ email: 'firstlast@gmail.com', employeeId: 'S901', inviteToken: aliasInvitation.token }));
    assert.equal(teacherCollision.response.status, 403); assert.equal(teacherCollision.result.message, denied.message);
    assert.equal((await mongoose.connection.collection('teacherinvitations').findOne({ _id: aliasInvitation.record._id })).consumedAt, undefined);
    assert.equal(await User.countDocuments(), 3);
  });
});
