import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, beforeEach, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { fixtures } from './helpers/fixture.js';

describe('shared authenticated request limits', { concurrency: false }, () => {
  const f = fixtures();
  let secondServer, secondUrl;
  before(async () => {
    secondServer = createApp({}).listen(0, '127.0.0.1');
    await once(secondServer, 'listening');
    secondUrl = `http://127.0.0.1:${secondServer.address().port}`;
  });
  beforeEach(async () => { await mongoose.connection.collection('requestcounters').deleteMany({}); });
  after(async () => { if (secondServer) await new Promise(resolve => secondServer.close(resolve)); });
  const request = async (url = f.url, user = f.student, path = '/api/auth/profile') => {
    const response = await fetch(url + path, { headers: { Cookie: f.clients.get(user.id).cookie } });
    return { response, body: await response.json() };
  };

  test('concurrent requests across two apps share one per-account quota and return safe 429 guidance', async t => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const results = await Promise.all(Array.from({ length: 181 }, (_, i) => request(i % 2 ? f.url : secondUrl)));
    assert.equal(results.filter(result => result.response.status === 200).length, 180);
    const denied = results.filter(result => result.response.status === 429);
    assert.equal(denied.length, 1);
    assert.equal(denied[0].body.code, 'RATE_LIMITED');
    assert.ok(Number(denied[0].response.headers.get('retry-after')) > 0);
    assert.equal(denied[0].response.headers.get('cache-control'), 'no-store');
    assert.equal(denied[0].response.headers.get('set-cookie'), null);
    assert.equal((await request(f.url, f.otherStudent)).response.status, 200, 'another account sharing the same IP retains its quota');
    const rows = await mongoose.connection.collection('requestcounters').find().toArray();
    assert.equal(rows.length, 2);
    assert.ok(rows.every(row => /^[a-f0-9]{64}$/.test(row._id) && row.expiresAt instanceof Date));
    for (const value of [f.student.id, f.student.email, '127.0.0.1', f.clients.get(f.student.id).cookie]) {
      assert.equal(JSON.stringify(rows).includes(value), false);
    }
  });

  test('exhausting read quota still permits explicit session revocation', async t => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    assert.equal((await request()).response.status, 200);
    await mongoose.connection.collection('requestcounters').updateMany({}, { $set: { count: 180 } });
    assert.equal((await request()).response.status, 429);
    const signedOut = await f.request('/api/auth/logout', { user: f.student, method: 'POST' });
    assert.equal(signedOut.status, 200);
    assert.equal((await request()).response.status, 401);
  });

  test('scan retries have their own quota without consuming report reads', async t => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const responses = await Promise.all(Array.from({ length: 31 }, () => f.request('/api/attendance/mark', {
      user: f.otherStudent, method: 'POST', body: { qrData: 'synthetic-invalid-qr-data' },
    })));
    assert.equal(responses.filter(response => response.status === 400).length, 30);
    assert.equal(responses.filter(response => response.status === 429).length, 1);
    assert.equal((await request(f.url, f.otherStudent)).response.status, 200);
    assert.equal(await mongoose.connection.collection('attendances').countDocuments(), 0);
    const alias = await f.request('/api/ATTENDANCE/MARK/', { user: f.otherStudent, method: 'POST', body: { qrData: 'synthetic-invalid-qr-data' } });
    assert.equal(alias.status, 429, 'case and trailing-slash aliases cannot switch scan quota groups');
  });

  test('exhausted QR polling quota does not prevent the owner stopping a live session', async t => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const lecture = await f.lecture();
    const started = await f.request(`/api/lectures/${lecture.id}/start-qr`, { method: 'POST' });
    assert.equal(started.status, 200);
    const sessionId = started.body.data.sessionId;
    const counters = mongoose.connection.collection('requestcounters');
    const before = (await counters.find().toArray()).map(row => row._id);
    assert.equal((await request(f.url, f.teacher, `/api/qr/status/${sessionId}`)).response.status, 200);
    await counters.updateMany({ _id: { $nin: before } }, { $set: { count: 60 } });
    assert.equal((await request(f.url, f.teacher, `/api/qr/status/${sessionId}`)).response.status, 429);
    assert.equal((await f.request(`/api/qr/stop/${sessionId}`, { method: 'POST' })).status, 200);
  });

  test('an encoded own-session ID can still be revoked after write quota exhaustion', async t => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const user = f.otherTeacher;
    const sessions = await f.request('/api/auth/sessions', { user });
    const sessionId = sessions.body.data.sessions.find(session => session.current).id;
    await f.request('/api/lectures', { user, method: 'POST', body: {} });
    await mongoose.connection.collection('requestcounters').updateMany({}, { $set: { count: 60 } });
    const encoded = '%' + sessionId.charCodeAt(0).toString(16) + sessionId.slice(1);
    const response = await f.request(`/api/auth/sessions/${encoded}`, { user, method: 'DELETE' });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.currentSessionRevoked, true);
  });

  test('counter storage failure fails closed without clearing a valid session or leaking driver details', async t => {
    const logged = [];
    t.mock.method(console, 'error', (...args) => logged.push(args));
    await mongoose.connection.db.createCollection('requestcounters').catch(error => { if (error.code !== 48) throw error; });
    await mongoose.connection.db.command({ collMod: 'requestcounters', validator: { count: { $lt: 0 } }, validationLevel: 'strict' });
    try {
      const result = await request(f.url, f.foreignStudent);
      assert.equal(result.response.status, 503);
      assert.equal(result.response.headers.get('set-cookie'), null);
      assert.doesNotMatch(JSON.stringify([result.body, logged]), /Document failed|MongoServerError|requestcounters|student@example.com/);
    } finally { await mongoose.connection.db.command({ collMod: 'requestcounters', validator: {} }); }
    assert.equal((await request(f.url, f.foreignStudent)).response.status, 200);
  });
});
