import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, afterEach, before, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import connectDB from '../src/config/database.js';

describe('application database wait and execution bounds', { concurrency: false }, () => {
  let replica, admin, uri;
  const previousUri = process.env.MONGODB_URI;
  const Probe = mongoose.model('DatabaseBoundProbe', new mongoose.Schema({ value: Number }, { autoCreate: false }));

  before(async () => {
    replica = await MongoMemoryReplSet.create({
      binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger', args: ['--setParameter', 'enableTestCommands=1'] },
    });
    // A single connection makes pool saturation deterministic; disable driver
    // retries here to observe one stage rather than multiple operation attempts.
    uri = replica.getUri('database_bounds') + '&maxPoolSize=1&retryReads=false&retryWrites=false&monitorCommands=true';
    process.env.MONGODB_URI = uri;
    await connectDB();
    admin = new mongoose.mongo.MongoClient(replica.getUri());
    await admin.connect();
    await Probe.createCollection();
    await Probe.create({ value: 1 });
  });
  const failpoint = (mode, data = {}) => admin.db('admin').command({ configureFailPoint: 'failCommand', mode, data });
  afterEach(async () => { await failpoint('off'); });
  after(async () => {
    await mongoose.disconnect();
    if (admin) await admin.close();
    if (replica) await replica.stop();
    if (previousUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previousUri;
  });

  test('normal reads and report aggregations send a finite server execution limit', async () => {
    const commands = [];
    const client = mongoose.connection.getClient();
    const track = event => { if (['find', 'aggregate'].includes(event.commandName)) commands.push(event.command); };
    client.on('commandStarted', track);
    try {
      assert.equal((await Probe.findOne({ value: 1 })).value, 1);
      assert.equal((await Probe.aggregate([{ $group: { _id: null, total: { $sum: '$value' } } }]))[0].total, 1);
      assert.equal(commands.length, 2);
      for (const command of commands) {
        assert.ok(command.maxTimeMS > 0 && command.maxTimeMS <= 3000, 'application reads must reach MongoDB with a server execution limit');
        assert.equal(command.timeoutMS, undefined);
      }
    } finally { client.off('commandStarted', track); }
  });

  test('an expensive read is stopped by MongoDB instead of running until completion', async () => {
    await assert.rejects(Probe.findOne({ $where: 'sleep(4000); return true;' }), error => error.code === 50);
    assert.equal((await Probe.findOne({ value: 1 })).value, 1, 'ordinary reads recover after the server timeout');
  });

  test('a saturated pool rejects excess work while the admitted read can finish', async () => {
    await failpoint({ times: 1 }, { failCommands: ['find'], blockConnection: true, blockTimeMS: 2500 });
    const client = mongoose.connection.getClient();
    const started = once(client, 'commandStarted');
    const admitted = Probe.findOne({ value: 1 }).exec();
    await started;
    try {
      await assert.rejects(Probe.findOne({ value: 1 }), error => error.name === 'MongoWaitQueueTimeoutError');
    } finally { assert.equal((await admitted).value, 1); }
  });

  test('a stalled database response releases the client socket and subsequent reads recover', async () => {
    await failpoint({ times: 1 }, { failCommands: ['find'], blockConnection: true, blockTimeMS: 6500 });
    await assert.rejects(Probe.findOne({ value: 1 }), error => error.name === 'MongoNetworkTimeoutError');
    assert.equal((await Probe.findOne({ value: 1 })).value, 1);
  });

  test('unsupported combined-timeout URI settings fail startup without leaking credentials', async () => {
    await mongoose.disconnect();
    try {
      for (const option of ['timeoutMS=100', 'TIMEOUTMS=0', 'timeoutMode=cursorLifetime']) {
        process.env.MONGODB_URI = uri + '&' + option;
        await assert.rejects(async () => connectDB(), error => {
          assert.match(error.message, /timeoutMS|timeoutMode/);
          assert.doesNotMatch(error.message, /mongodb:|database_bounds|127\.0\.0\.1/);
          return true;
        });
      }
    } finally {
      await mongoose.disconnect();
      process.env.MONGODB_URI = uri;
      await connectDB();
    }
  });

  test('a stalled session lookup returns a safe 503 without replacing a valid browser cookie', async t => {
    const { createApp } = await import('../src/app.js');
    const AuthSession = (await import('../src/models/AuthSession.js')).default;
    await AuthSession.init();
    const server = createApp({}).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}/api/auth/csrf`;
    try {
      const initial = await fetch(url);
      assert.equal(initial.status, 200);
      const cookie = initial.headers.get('set-cookie').split(';')[0];
      const csrfToken = (await initial.json()).data.csrfToken;
      const logged = [];
      t.mock.method(console, 'error', (...args) => logged.push(args));
      await failpoint({ times: 1 }, { failCommands: ['find'], blockConnection: true, blockTimeMS: 6500 });
      const stalled = await fetch(url, { headers: { Cookie: cookie } });
      assert.equal(stalled.status, 503);
      assert.equal(stalled.headers.get('set-cookie'), null);
      const body = await stalled.json();
      assert.equal(body.success, false);
      assert.doesNotMatch(body.message, /Mongo|socket|127\.0\.0\.1/);
      for (const secret of [cookie.split('=')[1], csrfToken, uri]) {
        assert.equal(JSON.stringify([body, logged]).includes(secret), false);
      }
      const recovered = await fetch(url, { headers: { Cookie: cookie } });
      assert.equal(recovered.status, 200);
      assert.equal(recovered.headers.get('set-cookie'), null);
      assert.equal((await recovered.json()).data.csrfToken, csrfToken);
    } finally { await new Promise(resolve => server.close(resolve)); }
  });
});
