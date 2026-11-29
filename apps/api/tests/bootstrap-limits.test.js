import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { after, before, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { fixtures } from './helpers/fixture.js';

// Removing bootstrap admission must admit the denied HTTP request or allocate
// a session below; changing identity to a forwarded header breaks shared limits.
describe('shared CSRF bootstrap admission', { concurrency: false }, () => {
  const f = fixtures();
  let secondServer, secondUrl;
  const counters = () => mongoose.connection.collection('requestcounters');
  const sessions = () => mongoose.connection.collection('authsessions');
  const bootstrap = async ({ url = f.url, cookie, headers = {} } = {}) => {
    const response = await fetch(url + '/api/auth/csrf', { headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers } });
    return { response, body: await response.json() };
  };
  const assertLimited = result => {
    assert.equal(result.response.status, 429);
    assert.equal(result.body.code, 'RATE_LIMITED');
    assert.ok(Number(result.response.headers.get('retry-after')) > 0);
    assert.equal(result.response.headers.get('set-cookie'), null);
    assert.equal(result.response.headers.get('cache-control'), 'no-store');
  };
  before(async () => {
    // The client is not this trusted proxy, so its forwarded address is ignored.
    secondServer = createApp({ TRUST_PROXY: '10.0.0.1' }).listen(0, '127.0.0.1');
    await once(secondServer, 'listening');
    secondUrl = `http://127.0.0.1:${secondServer.address().port}`;
  });
  after(async () => { if (secondServer) await new Promise(resolve => secondServer.close(resolve)); });

  test('two apps share anonymous allocation admission and forwarded spoofing cannot evade it', async t => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const initial = await bootstrap();
    assert.equal(initial.response.status, 200);
    const [row] = await counters().find().toArray();
    assert.ok(row, 'an anonymous allocation must consume shared admission');
    await counters().updateOne({ _id: row._id }, { $set: { count: 1998 } });
    const before = await sessions().countDocuments();
    const results = await Promise.all(Array.from({ length: 4 }, (_, i) => bootstrap({
      url: i % 2 ? secondUrl : f.url, headers: { 'X-Forwarded-For': `198.51.100.${i + 1}` },
    })));
    assert.equal(results.filter(result => result.response.status === 200).length, 2);
    results.filter(result => result.response.status !== 200).forEach(assertLimited);
    assert.equal(await sessions().countDocuments(), before + 2);
    const rows = await counters().find().toArray();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].count, 2002);
    assert.match(rows[0]._id, /^[a-f0-9]{64}$/);
    assert.ok(rows[0].expiresAt instanceof Date);
    assert.doesNotMatch(JSON.stringify(rows), /127\.0\.0\.1|198\.51\.100|attendance_session/);
  });

  for (const kind of ['authenticated', 'anonymous']) test(`${kind} context has 60 shared bootstrap reads without replacement or idle renewal`, async t => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const cookie = kind === 'authenticated' ? f.clients.get(f.student.id).cookie :
      (await bootstrap()).response.headers.get('set-cookie').split(';')[0];
    // Own test rows only: allocation admission is separate from context admission.
    await counters().deleteMany({});
    const before = await sessions().find().sort({ _id: 1 }).toArray();
    const results = [];
    for (let i = 0; i < 61; i++) results.push(await bootstrap({ url: i % 2 ? secondUrl : f.url, cookie }));
    assert.equal(results.filter(result => result.response.status === 200).length, 60);
    assert.equal(new Set(results.slice(0, 60).map(result => result.body.data.csrfToken)).size, 1);
    assertLimited(results[60]);
    assert.ok(results.every(result => result.response.headers.get('set-cookie') === null));
    assert.deepEqual(await sessions().find().sort({ _id: 1 }).toArray(), before);
    const [row] = await counters().find().toArray();
    const hash = createHash('sha256').update(cookie.split('=')[1]).digest('hex');
    const session = before.find(record => record._id === hash);
    for (const secret of [cookie, session._id, session.publicId]) assert.equal(JSON.stringify(row).includes(secret), false);
    assert.equal((await bootstrap({ cookie: f.clients.get(f.otherStudent.id).cookie })).response.status, 200);
  });

  test('explicitly trusted proxy addresses supply the allocation identity', async t => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    f.app.set('trust proxy', ['loopback']);
    try {
      assert.equal((await bootstrap({ headers: { 'X-Forwarded-For': '198.51.100.10' } })).response.status, 200);
      const [first] = await counters().find().toArray();
      assert.ok(first, 'trusted forwarded identity must consume allocation admission');
      await counters().updateOne({ _id: first._id }, { $set: { count: 2000 } });
      assertLimited(await bootstrap({ headers: { 'X-Forwarded-For': '198.51.100.10' } }));
      assert.equal((await bootstrap({ headers: { 'X-Forwarded-For': '198.51.100.11' } })).response.status, 200);
      assert.equal(await counters().countDocuments(), 2);
    } finally { f.app.set('trust proxy', false); }
  });

  test('a valid context retains CSRF and account access when anonymous allocation is exhausted', async t => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const issued = await bootstrap();
    const cookie = issued.response.headers.get('set-cookie').split(';')[0];
    const [allocation] = await counters().find().toArray();
    assert.ok(allocation, 'allocation admission must exist');
    await counters().updateOne({ _id: allocation._id }, { $set: { count: 2000 } });
    const before = await sessions().countDocuments();
    assertLimited(await bootstrap());
    const reused = await bootstrap({ cookie });
    assert.equal(reused.response.status, 200);
    assert.equal(reused.body.data.csrfToken, issued.body.data.csrfToken);
    assert.equal(reused.response.headers.get('set-cookie'), null);
    assert.equal(await sessions().countDocuments(), before);
    assert.equal((await f.request('/api/auth/profile', { user: f.student })).status, 200);
  });

  test('untrusted origins and cross-site fetches allocate neither sessions nor admission counters', async () => {
    const before = await sessions().countDocuments();
    for (const headers of [{ Origin: 'https://untrusted.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
      const result = await bootstrap({ headers });
      assert.equal(result.response.status, 403);
      assert.equal(result.response.headers.get('set-cookie'), null);
    }
    assert.equal(await sessions().countDocuments(), before);
    assert.equal(await counters().countDocuments(), 0);
  });

  test('counter validator failure fails closed for both paths with safe request-only logs', async t => {
    const logs = [];
    t.mock.method(console, 'error', (...args) => logs.push(args));
    await mongoose.connection.db.createCollection('requestcounters').catch(error => { if (error.code !== 48) throw error; });
    await mongoose.connection.db.command({ collMod: 'requestcounters', validator: { count: { $lt: 0 } }, validationLevel: 'strict' });
    const before = await sessions().find().sort({ _id: 1 }).toArray();
    const cookie = f.clients.get(f.foreignStudent.id).cookie;
    try {
      for (const input of [{}, { cookie }]) {
        const result = await bootstrap(input);
        assert.equal(result.response.status, 503);
        assert.equal(result.response.headers.get('set-cookie'), null);
        assert.ok(Number(result.response.headers.get('retry-after')) > 0);
        const requestId = result.response.headers.get('x-request-id');
        assert.ok(logs.some(entry => entry[1]?.requestId === requestId));
        assert.doesNotMatch(JSON.stringify([result.body, logs]), /Document failed|MongoServerError|requestcounters|127\.0\.0\.1|mongodb:|csrfToken|attendance_session|\/api\/auth/);
        assert.equal(JSON.stringify([result.body, logs]).includes(cookie), false);
      }
      assert.deepEqual(await sessions().find().sort({ _id: 1 }).toArray(), before);
      assert.ok(logs.every(entry => Object.keys(entry[1]).join() === 'requestId'));
    } finally { await mongoose.connection.db.command({ collMod: 'requestcounters', validator: {} }); }
    assert.equal((await bootstrap({ cookie })).response.status, 200);
  });

  test('allocation and existing-context windows renew without waiting for TTL cleanup', async t => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const issued = await bootstrap();
    const cookie = issued.response.headers.get('set-cookie').split(';')[0];
    assert.equal((await bootstrap({ cookie })).response.status, 200);
    const rows = await counters().find().toArray();
    assert.equal(rows.length, 2);
    for (const row of rows) await counters().updateOne({ _id: row._id }, { $set: { count: 2000 } });
    assertLimited(await bootstrap());
    assertLimited(await bootstrap({ cookie }));
    now = Math.floor(now / 60000) * 60000 + 60000;
    assert.equal((await bootstrap()).response.status, 200);
    const reused = await bootstrap({ cookie });
    assert.equal(reused.response.status, 200);
    assert.equal(reused.body.data.csrfToken, issued.body.data.csrfToken);
    assert.equal(reused.response.headers.get('set-cookie'), null);
    assert.equal(await counters().countDocuments(), 4, 'expired rows need not be deleted for the new bucket');
  });
});
