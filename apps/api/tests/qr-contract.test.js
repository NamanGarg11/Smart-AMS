import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import connectDB from '../src/config/database.js';
import { createApp } from '../src/app.js';
import { Lecture, QRSession } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';
import { operationResponses } from '../scripts/planner-contract.js';

const routes = {
  startQRSession: id => `/api/lectures/${id}/start-qr`,
  refreshQRToken: id => `/api/qr/refresh/${id}`,
  getQRStatus: id => `/api/qr/status/${id}`,
  stopQR: id => `/api/qr/stop/${id}`,
};

describe('teacher QR wire contract against real HTTP', { concurrency: false }, () => {
  const f = fixtures({ failpoints: true });
  const request = async (operation, id, { user = f.teacher, headers = {}, raw, privacy = true, url = f.url } = {}) => {
    const client = user && f.clients.get(user.id);
    const response = await fetch(url + routes[operation](id), {
      method: operation === 'getQRStatus' ? 'GET' : 'POST',
      headers: { Origin: 'http://127.0.0.1:3000', ...(client ? { Cookie: client.cookie, 'X-CSRF-Token': client.csrf } : {}),
        'Content-Type': 'application/json', ...headers }, ...(raw === undefined ? {} : { body: raw }),
    });
    const body = await response.json();
    const validate = operationResponses[operation]?.[response.status];
    assert.ok(validate, `${operation}: undocumented HTTP ${response.status}`);
    assert.equal(validate(body), true, JSON.stringify(validate.errors));
    assert.ok(response.headers.get('x-request-id'));
    if (privacy) {
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    }
    return { status: response.status, body, headers: response.headers };
  };
  const start = async () => {
    const lecture = await f.lecture();
    const result = await request('startQRSession', lecture.id);
    assert.equal(result.status, 200);
    return { lecture, ...result.body.data };
  };
  const rejectsLeak = (operation, body, target) => {
    for (const key of ['roster', 'scannedBy', 'signingKey', 'password', 'credentialTag', 'createdAt', '__v']) {
      const copy = structuredClone(body);
      target(copy)[key] = 'private';
      assert.equal(operationResponses[operation][200](copy), false, `${operation}: ${key}`);
    }
  };

  test('new/reused start, refresh and active status expose only authorized display projections', async () => {
    const started = await start();
    assert.equal(started.reused, false);
    assert.equal(started.duration, 60000);
    assert.equal(started.refreshInterval, 6000);
    const reused = await request('startQRSession', started.lecture.id);
    assert.equal(reused.body.message, 'QR session already active');
    assert.equal(reused.body.data.reused, true);
    assert.equal(reused.body.data.sessionId, started.sessionId);
    const inconsistent = structuredClone(reused.body);
    inconsistent.data.reused = false;
    assert.equal(operationResponses.startQRSession[200](inconsistent), false);
    for (const operation of ['refreshQRToken', 'getQRStatus']) {
      const result = await request(operation, started.sessionId);
      assert.equal(result.status, 200);
      assert.equal(result.body.data.isActive, true);
      assert.match(result.body.data.token, /^[0-9a-f]{64}$/);
      assert.equal(JSON.parse(result.body.data.qrData).protocol, 'hmac-v1');
      assert.match(result.body.data.qrCodeDataURL, /^data:image\/png;base64,/);
      rejectsLeak(operation, result.body, body => body.data);
      if (operation === 'getQRStatus') {
        assert.equal(result.body.data.currentToken, result.body.data.token);
        assert.deepEqual(Object.keys(result.body.data.lecture).sort(), ['_id', 'teacherId', 'lectureName', 'class', 'section'].sort());
        rejectsLeak(operation, result.body, body => body.data.lecture);
      }
    }
    rejectsLeak('startQRSession', reused.body, body => body.data);
    assert.equal((await Lecture.findById(started.lecture.id)).roster.length, 2);
  });

  test('terminal live rows and retained evidence omit every display credential; Stop is idempotent', async () => {
    const started = await start();
    for (const cleaned of [false, true]) {
      if (cleaned) await QRSession.deleteOne({ sessionId: started.sessionId });
      const stopped = await request('stopQR', started.sessionId);
      assert.equal(stopped.status, 200);
      assert.deepEqual(stopped.body, { success: true, message: 'QR session stopped successfully' });
      const status = await request('getQRStatus', started.sessionId);
      assert.equal(status.status, 200);
      assert.equal(status.body.data.isActive, false);
      assert.equal(status.body.data.timeRemaining, 0);
      assert.ok(status.body.data.stoppedAt);
      for (const key of ['token', 'currentToken', 'qrData', 'qrCodeDataURL', 'tokenGeneratedAt']) {
        assert.equal(key in status.body.data, false);
        const copy = structuredClone(status.body); copy.data[key] = 'private';
        assert.equal(operationResponses.getQRStatus[200](copy), false);
      }
      rejectsLeak('getQRStatus', status.body, body => body.data);
      assert.equal((await request('refreshQRToken', started.sessionId)).status, 400);
    }
    assert.equal((await request('startQRSession', started.lecture.id)).status, 409);
  });

  test('expired status stops transactionally; legacy/evidence omission and null fields preserve JSON shape', async () => {
    const started = await start();
    await QRSession.updateOne({ sessionId: started.sessionId }, { endTime: new Date(Date.now() - 1000) });
    const expired = await request('getQRStatus', started.sessionId);
    assert.equal(expired.body.data.isActive, false);
    assert.equal('stoppedAt' in expired.body.data, false);
    assert.equal((await QRSession.findOne({ sessionId: started.sessionId })).isActive, false);
    await QRSession.deleteOne({ sessionId: started.sessionId });
    const evidence = mongoose.connection.collection('sessionevidences');
    await evidence.updateOne({ _id: started.sessionId }, { $unset: { startTime: '' }, $set: { stoppedAt: null } });
    const retained = await request('getQRStatus', started.sessionId);
    assert.equal('startTime' in retained.body.data, false);
    assert.equal(retained.body.data.stoppedAt, null);
    await evidence.updateOne({ _id: started.sessionId }, { $set: { startTime: null } });
    assert.equal((await request('getQRStatus', started.sessionId)).body.data.startTime, null);
    await evidence.updateOne({ _id: started.sessionId }, { $unset: { expiresAt: '' } });
    assert.equal('endTime' in (await request('getQRStatus', started.sessionId)).body.data, false);
    await evidence.updateOne({ _id: started.sessionId }, { $set: { expiresAt: null } });
    assert.equal((await request('getQRStatus', started.sessionId)).body.data.endTime, null);
  });

  test('legacy UUID display compatibility stays authorized and closed', async () => {
    const lecture = await f.lecture();
    const now = Date.now(), sessionId = randomUUID(), token = randomUUID();
    const qrData = JSON.stringify({ sessionId, lectureId: lecture.id, token, timestamp: now });
    await QRSession.create({ sessionId, lectureId: lecture._id, protocol: 'legacy-uuid-v1', qrData,
      currentToken: token, startTime: new Date(now), endTime: new Date(now + 60000), tokenGeneratedAt: new Date(now) });
    for (const operation of ['getQRStatus', 'refreshQRToken']) {
      const result = await request(operation, sessionId);
      assert.equal(result.status, 200);
      assert.match(result.body.data.token, /^[0-9a-f-]{36}$/i);
      assert.equal(JSON.parse(result.body.data.qrData).protocol, undefined);
    }
  });

  test('authentication, role, ownership, missing resources and literal-case ID lookups retain their errors', async () => {
    const started = await start();
    for (const operation of Object.keys(routes)) {
      const id = operation === 'startQRSession' ? started.lecture.id : started.sessionId;
      assert.equal((await request(operation, id, { user: f.student })).status, 403);
      assert.equal((await request(operation, id, { user: f.otherTeacher })).status, 403);
      assert.equal((await request(operation, 'invalid')).status, 400);
      assert.equal((await request(operation, operation === 'startQRSession' ? 'f'.repeat(24) : randomUUID())).status, 404);
    }
    assert.equal((await request('getQRStatus', started.sessionId, { user: null })).status, 401);
    assert.equal((await request('getQRStatus', started.sessionId.toUpperCase())).status, 404);
    assert.equal((await request('startQRSession', started.lecture.id.toUpperCase())).status, 200);
    await Lecture.deleteOne({ _id: started.lecture._id });
    assert.equal((await request('getQRStatus', started.sessionId)).status, 404);
  });

  test('unsafe CSRF/origin checks precede parsing/auth; parser and CORS failures use shared envelopes', async () => {
    const id = (await f.lecture()).id;
    const csrf = await request('startQRSession', id, { user: null, raw: '{' });
    assert.equal(csrf.status, 403); assert.equal(csrf.body.code, 'CSRF_INVALID');
    assert.equal((await request('startQRSession', id, { raw: '{' })).status, 400);
    assert.equal((await request('startQRSession', id, { raw: JSON.stringify({ ignored: 'x'.repeat(65536) }) })).status, 413);
    assert.equal((await request('startQRSession', id, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    const cors = await request('getQRStatus', randomUUID(), { headers: { Origin: 'https://disallowed.example' }, privacy: false });
    assert.equal(cors.status, 403);
    assert.equal(cors.headers.get('cache-control'), null);
    assert.equal('requestId' in cors.body, false);
  });

  test('QR/write quotas, readiness and counter failures preserve retry headers', async t => {
    const now = Date.now(); t.mock.method(Date, 'now', () => now);
    const started = await start();
    await request('getQRStatus', started.sessionId);
    await mongoose.connection.collection('requestcounters').updateMany({}, { $set: { count: 2000 } });
    for (const operation of Object.keys(routes)) {
      const result = await request(operation, operation === 'startQRSession' ? started.lecture.id : started.sessionId);
      assert.equal(result.status, 429);
      assert.match(result.headers.get('retry-after'), /^[1-9][0-9]*$/);
    }
    f.app.locals.draining = true;
    try { assert.equal((await request('getQRStatus', started.sessionId)).headers.get('retry-after'), '1'); }
    finally { f.app.locals.draining = false; }
    await mongoose.connection.collection('requestcounters').deleteMany({});
    t.mock.method(console, 'error', () => {});
    await mongoose.connection.db.command({ collMod: 'requestcounters', validator: { count: { $lt: 0 } }, validationLevel: 'strict' });
    try {
      const result = await request('getQRStatus', started.sessionId);
      assert.equal(result.status, 503);
      assert.equal(result.body.message, 'Request service temporarily unavailable');
      assert.equal(result.headers.get('retry-after'), '1');
    } finally { await mongoose.connection.db.command({ collMod: 'requestcounters', validator: {} }); }
  });

  test('configuration and representative controller failures retain operation-specific envelopes', async t => {
    t.mock.method(console, 'error', () => {});
    const started = await start();
    const lookup = t.mock.method(QRSession, 'findOne', () => { throw new Error('synthetic storage failure'); });
    for (const [operation, status] of [['getQRStatus', 500], ['stopQR', 500], ['refreshQRToken', 503]]) {
      const result = await request(operation, started.sessionId);
      assert.equal(result.status, status);
      assert.equal(result.headers.get('retry-after'), operation === 'refreshQRToken' ? '1' : null);
    }
    lookup.mock.restore();
    const key = process.env.QR_ACTIVE_KEY_ID; process.env.QR_ACTIVE_KEY_ID = 'missing';
    try { assert.equal((await request('startQRSession', (await f.lecture()).id)).status, 503); }
    finally { process.env.QR_ACTIVE_KEY_ID = key; }
    await mongoose.connection.db.command({ collMod: 'lectures', validator: { status: { $ne: 'active' } }, validationLevel: 'strict' });
    try { assert.equal((await request('startQRSession', (await f.lecture()).id)).status, 500); }
    finally { await mongoose.connection.db.command({ collMod: 'lectures', validator: {} }); }
  });

  test('session authority failure retains the cookie without a retry header', async t => {
    t.mock.method(console, 'error', () => {});
    const started = await start();
    const admin = mongoose.connection.getClient().db('admin');
    await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['find'], errorCode: 2 } });
    try {
      const result = await request('getQRStatus', started.sessionId);
      assert.equal(result.status, 503);
      assert.equal(result.body.message, 'Session service temporarily unavailable');
      assert.equal(result.headers.get('retry-after'), null);
      assert.equal(result.headers.get('set-cookie'), null);
    } finally { await admin.command({ configureFailPoint: 'failCommand', mode: 'off' }); }
  });

  test('global QR response deadline carries the matching request ID', async t => {
    t.mock.method(console, 'error', () => {});
    const started = await start();
    const server = createApp({ API_REQUEST_TIMEOUT_MS: '100' }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const admin = mongoose.connection.getClient().db('admin');
    try {
      await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['find'], blockConnection: true, blockTimeMS: 350 } });
      const result = await request('getQRStatus', started.sessionId, { url: `http://127.0.0.1:${server.address().port}` });
      assert.equal(result.status, 504);
      assert.equal(result.body.requestId, result.headers.get('x-request-id'));
      await delay(400);
    } finally { await admin.command({ configureFailPoint: 'failCommand', mode: 'off' }); await new Promise(resolve => server.close(resolve)); }
  });

  test('real Stop transaction busy/uncertain outcomes use shared schemas with isolated fault cleanup', async () => {
    const started = await start();
    const control = new mongoose.mongo.MongoClient(f.replica.getUri());
    await control.connect();
    const admin = control.db('admin'), client = mongoose.connection.getClient();
    let transactionSession;
    const track = event => { if (event.commandName === 'commitTransaction') transactionSession = event.command.lsid; };
    client.on('commandStarted', track);
    try {
      for (const [code, data] of [['TRANSACTION_BUSY', { failCommands: ['update'], errorCode: 112, errorLabels: ['TransientTransactionError'] }],
        ['TRANSACTION_UNCERTAIN', { failCommands: ['commitTransaction'], errorCode: 91, errorLabels: ['UnknownTransactionCommitResult'] }]]) {
        await admin.command({ configureFailPoint: 'failCommand', mode: { times: 6 }, data });
        try {
          const result = await request('stopQR', started.sessionId);
          assert.equal(result.status, 503); assert.equal(result.body.code, code);
        } finally { await admin.command({ configureFailPoint: 'failCommand', mode: 'off' }); }
      }
    } finally {
      client.off('commandStarted', track);
      if (transactionSession) await admin.command({ killSessions: [transactionSession] });
      await control.close();
      await mongoose.disconnect();
      await connectDB(f.replica.getUri() + '&monitorCommands=true');
    }
  });
});
