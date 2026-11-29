import assert from 'node:assert/strict';
import { after, afterEach, before, describe, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import connectDB from '../src/config/database.js';

import { runTransaction } from '../src/utils/transactions.js';

describe('bounded transaction retries and commit outcomes', { concurrency: false }, () => {
  let replica, admin;
  const Probe = mongoose.model('TransactionBudgetProbe', new mongoose.Schema({ value: Number }));
  before(async () => {
    replica = await MongoMemoryReplSet.create({
      binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger', args: ['--setParameter', 'enableTestCommands=1'] },
    });
    await connectDB(replica.getUri() + '&monitorCommands=true');
    admin = new mongoose.mongo.MongoClient(replica.getUri());
    await admin.connect();
    await Probe.createCollection();
  });
  const failpoint = (mode, data = {}) => admin.db('admin').command({ configureFailPoint: 'failCommand', mode, data });
  afterEach(async () => { await failpoint('off'); await Probe.deleteMany({}); });
  after(async () => { await mongoose.disconnect(); if (admin) await admin.close(); if (replica) await replica.stop(); });

  test('an expired callback is aborted before commit and does not persist its writes', async () => {
    await assert.rejects(runTransaction(Probe.db, async session => {
      await Probe.create([{ value: 1 }], { session });
      await delay(100);
    }, { budgetMs: 40 }), error => error.code === 'TRANSACTION_TIMEOUT');
    assert.equal(await Probe.countDocuments(), 0);
  });

  test('repeated transient failures stop after bounded callback attempts', async () => {
    // The old runner succeeds on attempt six; the application must stop earlier.
    await failpoint({ times: 5 }, { failCommands: ['insert'], errorCode: 112, errorLabels: ['TransientTransactionError'] });
    let callbacks = 0;
    await assert.rejects(runTransaction(Probe.db, async session => {
      callbacks++;
      await Probe.create([{ value: 2 }], { session });
    }), error => error.code === 'TRANSACTION_BUSY');
    assert.equal(callbacks, 3);
    await failpoint('off');
    assert.equal(await Probe.countDocuments(), 0);
  });

  test('an uncertain commit retries commit without replaying the callback', async () => {
    await failpoint({ times: 1 }, { failCommands: ['commitTransaction'], errorCode: 91,
      errorLabels: ['UnknownTransactionCommitResult'] });
    let callbacks = 0;
    const row = await runTransaction(Probe.db, async session => {
      callbacks++;
      return (await Probe.create([{ value: 3 }], { session }))[0];
    });
    assert.equal(callbacks, 1);
    assert.equal(row.value, 3);
    assert.equal(await Probe.countDocuments(), 1);
  });

  test('repeated uncertain commits stop without replaying the transaction body', async () => {
    await failpoint({ times: 6 }, { failCommands: ['commitTransaction'], errorCode: 91,
      errorLabels: ['UnknownTransactionCommitResult'] });
    let callbacks = 0, commits = 0;
    const client = mongoose.connection.getClient();
    const track = event => { if (event.commandName === 'commitTransaction') commits++; };
    client.on('commandStarted', track);
    try {
      await assert.rejects(runTransaction(Probe.db, async session => {
        callbacks++;
        await Probe.create([{ value: 6 }], { session });
      }), error => error.code === 'TRANSACTION_UNCERTAIN');
      assert.equal(callbacks, 1);
      assert.ok(commits <= 4, 'two commit calls may each include one driver retry');
    } finally { client.off('commandStarted', track); }
  });

  test('a permanent callback failure rolls back and preserves the original error', async () => {
    const conflict = Object.assign(new Error('Synthetic conflict'), { status: 409 });
    await assert.rejects(runTransaction(Probe.db, async session => {
      await Probe.create([{ value: 4 }], { session });
      throw conflict;
    }), error => error === conflict);
    assert.equal(await Probe.countDocuments(), 0);
  });

  test('a commit execution timeout does not replay the callback or commit loop', async () => {
    await failpoint({ times: 1 }, { failCommands: ['commitTransaction'], errorCode: 50,
      errorLabels: ['UnknownTransactionCommitResult'] });
    let callbacks = 0, commits = 0;
    const client = mongoose.connection.getClient();
    const track = event => { if (event.commandName === 'commitTransaction') commits++; };
    client.on('commandStarted', track);
    try {
      await assert.rejects(runTransaction(Probe.db, async session => {
        callbacks++;
        await Probe.findOne({ value: 5 }).session(session);
      }), error => error.code === 50);
      assert.equal(callbacks, 1);
      assert.equal(commits, 1);
    } finally { client.off('commandStarted', track); }
  });
});
