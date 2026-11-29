import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { after, before, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { createApp } from '../src/app.js';

describe('availability and process lifecycle', { concurrency: false }, () => {
  let replica, server, baseUrl, app;
  const children = new Set();
  before(async () => {
    replica = await MongoMemoryReplSet.create({
      binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    app = createApp({});
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    for (const child of children) child.kill('SIGKILL');
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    if (replica) await replica.stop();
  });
  const get = path => fetch(`${baseUrl}${path}`, { signal: AbortSignal.timeout(2000) });

  test('liveness stays available without a database connection', async () => {
    const response = await get('/health/live');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'alive' });
    assert.equal(response.headers.get('cache-control'), 'no-store');
  });

  test('readiness and API requests fail safely while disconnected', async () => {
    for (const path of ['/health/ready', '/api/auth/profile']) {
      const response = await get(path);
      assert.equal(response.status, 503);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('retry-after'), '1');
      const body = await response.json();
      assert.equal(JSON.stringify(body).includes('Mongo'), false);
    }
  });

  test('readiness reflects a real database connection, disconnect and reconnect', async () => {
    await mongoose.connect(replica.getUri(), { autoIndex: false });
    let response = await get('/health/ready');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ready' });
    await mongoose.disconnect();
    assert.equal((await get('/health/ready')).status, 503);
    assert.equal((await get('/api/auth/profile')).status, 503);
    await mongoose.connect(replica.getUri(), { autoIndex: false });
    assert.equal((await get('/health/ready')).status, 200);
    // With the DB available, the API reaches its ordinary auth check.
    assert.equal((await get('/api/auth/profile')).status, 401);
  });

  test('draining removes readiness and rejects new API work while liveness stays up', async () => {
    app.locals.draining = true;
    try {
      assert.equal((await get('/health/ready')).status, 503);
      assert.equal((await get('/api/auth/profile')).status, 503);
      assert.equal((await get('/health/live')).status, 200);
    } finally { app.locals.draining = false; }
  });

  function launch(uri) {
    const child = spawn(process.execPath, ['src/server.js'], {
      cwd: new URL('..', import.meta.url),
      env: { ...process.env, MONGODB_URI: uri, PORT: '0', NODE_ENV: 'test',
        CORS_ORIGINS: 'http://localhost:3000' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.add(child);
    let output = '';
    child.stdout.on('data', data => { output += data; });
    child.stderr.on('data', data => { output += data; });
    const exited = once(child, 'exit').then(result => { children.delete(child); return result; });
    async function listening() {
      const deadline = AbortSignal.timeout(10000);
      while (!/Server (?:running|listening) on port (\d+)/.test(output)) {
        await Promise.race([once(child.stdout, 'data', { signal: deadline }),
          exited.then(() => { throw new Error('Server exited before listening'); })]);
      }
      const port = Number(output.match(/Server (?:running|listening) on port (\d+)/)[1]);
      assert.ok(port > 0, 'startup must report its actual listening port');
      return port;
    }
    return { child, exited, listening, output: () => output };
  }

  async function csrfHeaders(port) {
    const response = await fetch(`http://127.0.0.1:${port}/api/auth/csrf`);
    assert.equal(response.status, 200);
    return { Origin: 'http://localhost:3000', Cookie: response.headers.getSetCookie()[0].split(';')[0],
      'X-CSRF-Token': (await response.json()).data.csrfToken };
  }

  test('failed database startup never listens and does not leak connection details', { timeout: 15000 }, async () => {
    const runtime = launch('mongodb://127.0.0.1:1/synthetic_private_database?serverSelectionTimeoutMS=200&connectTimeoutMS=100');
    const [code, signal] = await runtime.exited;
    assert.equal(code, 1);
    assert.equal(signal, null);
    assert.doesNotMatch(runtime.output(), /Server (?:running|listening) on port/);
    assert.doesNotMatch(runtime.output(), /127\.0\.0\.1|synthetic_private_database/);
  });

  test('SIGTERM completes an admitted request before closing the process', { timeout: 15000 }, async () => {
    const runtime = launch(replica.getUri('runtime_fixture'));
    const port = await runtime.listening();
    const response = await fetch(`http://127.0.0.1:${port}/health/ready`);
    assert.equal(response.status, 200);
    await response.arrayBuffer();
    const payload = JSON.stringify({ email: 'invalid', password: 'invalid' });
    const pending = httpRequest({ hostname: '127.0.0.1', port, path: '/api/auth/login', method: 'POST',
      headers: { ...await csrfHeaders(port), 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), Expect: '100-continue' } });
    const completed = new Promise((resolve, reject) => {
      pending.on('response', result => { result.resume(); result.on('end', () => resolve(result.statusCode)); });
      pending.on('error', reject);
    });
    const admitted = once(pending, 'continue');
    pending.write(payload.slice(0, 5));
    // Node sends 100 Continue then synchronously dispatches the request through the
    // app's admission gate, before a subsequent signal callback can begin draining.
    await admitted;
    const draining = once(runtime.child.stdout, 'data');
    runtime.child.kill('SIGTERM');
    await draining;
    runtime.child.kill('SIGINT');
    pending.end(payload.slice(5));
    assert.equal(await completed, 400);
    const [code, signal] = await runtime.exited;
    assert.equal(code, 0);
    assert.equal(signal, null);
    assert.match(runtime.output(), /draining/i);
  });

  test('an API upload deadline releases an unfinished request during graceful drain', { timeout: 15000 }, async () => {
    const runtime = launch(replica.getUri('budget_drain_fixture'));
    const port = await runtime.listening();
    const pending = httpRequest({ hostname: '127.0.0.1', port, path: '/api/auth/login', method: 'POST',
      headers: { ...await csrfHeaders(port), 'Content-Type': 'application/json', 'Content-Length': 1000, Expect: '100-continue' } });
    const completed = new Promise((resolve, reject) => {
      pending.on('response', response => { response.resume(); response.on('end', () => resolve(response.statusCode)); });
      pending.on('error', reject);
    });
    const admitted = once(pending, 'continue');
    pending.write('{');
    await admitted;
    runtime.child.kill('SIGTERM');
    assert.equal(await completed, 504);
    pending.destroy();
    const [code, signal] = await runtime.exited;
    assert.equal(code, 0);
    assert.equal(signal, null);
    assert.doesNotMatch(runtime.output(), /Shutdown deadline exceeded/);
  });

  test('shutdown still forces an unfinished non-API upload at the drain deadline', { timeout: 40000 }, async () => {
    const runtime = launch(replica.getUri('stalled_runtime_fixture'));
    const port = await runtime.listening();
    // This non-API path has the transport/upload limits but no API response timer.
    const pending = httpRequest({ hostname: '127.0.0.1', port, path: '/', method: 'POST',
      headers: { ...await csrfHeaders(port), 'Content-Type': 'application/json', 'Content-Length': 1000, Expect: '100-continue' } });
    pending.on('error', () => {}); // A forced close is the expected outcome for this stalled upload.
    const admitted = once(pending, 'continue');
    pending.write('{');
    await admitted;
    runtime.child.kill('SIGTERM');
    const [code, signal] = await runtime.exited;
    pending.destroy();
    assert.equal(code, 1);
    assert.equal(signal, null);
    assert.match(runtime.output(), /Shutdown deadline exceeded/);
  });
});
