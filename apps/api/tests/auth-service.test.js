import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import connectDB from '../src/config/database.js';
import { User } from '../src/models/index.js';
import AuthSession from '../src/models/AuthSession.js';
import { issueSession } from '../src/utils/browserSessions.js';

import * as service from '../src/services/authService.ts';

const body = (changes = {}) => ({ name: 'Synthetic Student', email: 'student@example.com', employeeId: 'S001',
  password: 'Synthetic123', role: 'student', department: 'Science', class: 'BSc', section: 'A', ...changes });

describe('auth service with owned MongoDB and no HTTP server', { concurrency: false }, () => {
  let replica;
  before(async () => {
    replica = await MongoMemoryReplSet.create({ binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await connectDB(replica.getUri());
    await User.createIndexes();
    await AuthSession.createIndexes();
  });
  beforeEach(async () => { await AuthSession.deleteMany({}); await User.deleteMany({}); });
  after(async () => { try { await mongoose.disconnect(); } finally { if (replica) await replica.stop(); } });

  test('student registration rotates a previous allocation and duplicate accounts leave it unchanged', async () => {
    const previous = await issueSession();
    const result = await service.registerAccount({ body: body(), previousSession: previous });
    assert.equal(result.user.role, 'student');
    assert.notEqual(result.user.password, 'Synthetic123');
    assert.ok((await AuthSession.findById(previous.record._id)).revokedAt);
    assert.equal(result.issued.record.userId.toString(), result.user._id.toString());
    const next = await issueSession();
    await assert.rejects(service.registerAccount({ body: body(), previousSession: next }), { code: 11000 });
    assert.equal((await AuthSession.findById(next.record._id)).revokedAt, undefined);
    assert.equal(await User.countDocuments(), 1);
    await assert.rejects(service.registerAccount({ body: body({ role: 'teacher' }) }), { status: 403 });
  });

  test('session insertion failure rolls back the new account and previous session revocation', async () => {
    const previous = await issueSession();
    await mongoose.connection.db.command({ collMod: 'authsessions', validator: { userId: { $eq: null } }, validationLevel: 'strict' });
    try {
      await assert.rejects(service.registerAccount({ body: body(), previousSession: previous }), { code: 121 });
      assert.equal(await User.countDocuments(), 0);
      assert.equal((await AuthSession.findById(previous.record._id)).revokedAt, undefined);
      assert.equal(await AuthSession.countDocuments(), 1);
    } finally { await mongoose.connection.db.command({ collMod: 'authsessions', validator: {} }); }
  });

  test('login rejects absent, inactive and wrong-password accounts without allocating sessions', async () => {
    const user = await User.create(body());
    for (const credentials of [{ email: 'missing@example.com', password: 'Synthetic123' }, { email: user.email, password: 'Wrong123' }]) {
      await assert.rejects(service.loginAccount({ body: credentials }), { status: 401, message: 'Invalid email or password' });
    }
    await User.updateOne({ _id: user._id }, { isActive: false });
    await assert.rejects(service.loginAccount({ body: body() }), { status: 401, message: 'Invalid email or password' });
    assert.equal(await AuthSession.countDocuments(), 0);
    assert.equal((await User.findById(user._id)).lastLoginAt, undefined);
  });

  test('login transaction failure preserves last login and the previous allocation', async () => {
    const user = await User.create(body());
    const previous = await issueSession();
    await mongoose.connection.db.command({ collMod: 'authsessions', validator: { userId: { $eq: null } }, validationLevel: 'strict' });
    try {
      await assert.rejects(service.loginAccount({ body: body(), previousSession: previous }), { code: 121 });
      assert.equal((await User.findById(user._id)).lastLoginAt, undefined);
      assert.equal((await AuthSession.findById(previous.record._id)).revokedAt, undefined);
    } finally { await mongoose.connection.db.command({ collMod: 'authsessions', validator: {} }); }
  });

  test('listing, single revocation and logout-all retain account scope and durable session epochs', async () => {
    const { user, issued } = await service.registerAccount({ body: body() });
    const second = await service.loginAccount({ body: body() });
    const foreign = await service.registerAccount({ body: body({ email: 'other@example.com', employeeId: 'S002' }) });
    const list = await service.listAccountSessions({ user, currentSessionId: issued.record._id, query: {} });
    assert.equal(list.pagination.total, 2);
    assert.equal(list.sessions.filter(row => row.current).length, 1);
    assert.ok(list.sessions.every(row => !('_id' in row) && !('credentialTag' in row) && !('userId' in row)));
    await assert.rejects(service.revokeAccountSession({ userId: user._id, sessionId: foreign.issued.record.publicId,
      currentSessionId: issued.record._id }), { status: 404 });
    assert.equal(await service.revokeAccountSession({ userId: user._id, sessionId: second.issued.record.publicId,
      currentSessionId: issued.record._id }), false);
    await service.logoutAccount({ userId: foreign.user._id, sessionId: issued.record._id });
    assert.equal((await AuthSession.findById(issued.record._id)).revokedAt, undefined);
    await service.logoutAllAccounts({ userId: user._id });
    assert.equal((await User.findById(user._id)).sessionVersion, 1);
    assert.equal(await AuthSession.countDocuments({ userId: user._id, revokedAt: null }), 0);
    assert.equal((await AuthSession.findById(foreign.issued.record._id)).revokedAt, undefined);
    const later = await service.loginAccount({ body: body() });
    assert.equal(later.issued.record.sessionVersion, 1);
    assert.equal(await service.revokeAccountSession({ userId: user._id, sessionId: later.issued.record.publicId,
      currentSessionId: later.issued.record._id }), true);
  });
});
