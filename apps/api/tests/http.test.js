import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.js';

async function request(env, headers = {}, method = 'GET', path = '/') {
  const app = createApp(env);
  let clientIp;
  const server = createServer((req, res) => {
    res.on('finish', () => { clientIp = req.ip; });
    app(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers, method });
    const body = await response.text();
    return { response, body, clientIp };
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('development allows local frontend origins with credentials', async () => {
  for (const origin of ['http://localhost:3000', 'http://127.0.0.1:3000']) {
    const { response } = await request({}, { Origin: origin });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
    assert.match(response.headers.get('vary'), /Origin/);
  }
});

test('production allows only its application origin, including preflights', async () => {
  const env = { NODE_ENV: 'production', APP_ORIGIN: 'https://frontend.example.com', CORS_ORIGINS: 'https://frontend.example.com' };
  const { response } = await request(env, { Origin: 'https://frontend.example.com', 'Access-Control-Request-Method': 'POST' }, 'OPTIONS');
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://frontend.example.com');
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
});

test('production derives CORS from APP_ORIGIN and rejects inconsistent or additional trusted origins', async () => {
  const env = { NODE_ENV: 'production', APP_ORIGIN: 'https://frontend.example.com' };
  assert.equal((await request(env, { Origin: env.APP_ORIGIN })).response.status, 200);
  for (const CORS_ORIGINS of ['https://other.example.com', `${env.APP_ORIGIN},https://other.example.com`]) {
    assert.throws(() => createApp({ ...env, CORS_ORIGINS }), /APP_ORIGIN|CORS_ORIGINS/);
  }
});

test('blocked preflight is a safe JSON 403 without CORS access', async () => {
  const { response, body } = await request({ CORS_ORIGINS: 'https://frontend.example.com' }, {
    Origin: 'https://untrusted.example.com', 'Access-Control-Request-Method': 'POST',
  }, 'OPTIONS');
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.deepEqual(JSON.parse(body), { success: false, message: 'Origin is not allowed' });
});

test('no-Origin clients can call the API without a browser access grant', async () => {
  const { response } = await request({ NODE_ENV: 'production', APP_ORIGIN: 'https://frontend.example.com', CORS_ORIGINS: 'https://frontend.example.com' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
});

test('invalid or missing production origin configuration fails before serving', () => {
  assert.throws(() => createApp({ NODE_ENV: 'production' }), /CORS_ORIGINS/);
  for (const origin of ['*', 'null', 'https://frontend.example.com/path', 'https://user:pass@frontend.example.com', 'https://frontend.example.com?x=1']) {
    assert.throws(() => createApp({ CORS_ORIGINS: origin }), /CORS_ORIGINS/);
  }
});

test('forwarded client IP is ignored when proxy trust is absent', async () => {
  const { clientIp } = await request({}, { 'X-Forwarded-For': '198.51.100.23' });
  assert.equal(clientIp, '127.0.0.1');
});

test('explicit loopback trust permits a directly connected trusted proxy', async () => {
  const { clientIp } = await request({ TRUST_PROXY: 'loopback' }, { 'X-Forwarded-For': '198.51.100.23' });
  assert.equal(clientIp, '198.51.100.23');
});

test('an untrusted direct peer cannot spoof the forwarded client IP', async () => {
  const { clientIp } = await request({ TRUST_PROXY: '192.0.2.10/32' }, { 'X-Forwarded-For': '198.51.100.23' });
  assert.equal(clientIp, '127.0.0.1');
});

test('unbounded proxy or malformed proxy settings fail closed', () => {
  for (const value of ['true', '1', '*', '0.0.0.0/0', '::/0', '192.0.2.1/99', 'not-a-proxy']) {
    assert.throws(() => createApp({ TRUST_PROXY: value }), /TRUST_PROXY/);
  }
});


test('unavailable API responses remain private and explicitly opt out of indexing', async () => {
  const { response } = await request({}, {}, 'GET', '/api/auth/profile');
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
});

test('API responses include browser security policy even when readiness or CORS rejects them', async () => {
  for (const [path, headers] of [['/api/auth/profile', {}], ['/health/live', {}],
    ['/api/auth/profile', { Origin: 'https://untrusted.example.com' }]]) {
    const { response } = await request({}, headers, 'GET', path);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(response.headers.get('content-security-policy'), "frame-ancestors 'none'; object-src 'none'; base-uri 'self'");
    assert.equal(response.headers.get('permissions-policy'), 'camera=(self), microphone=(), geolocation=()');
    assert.equal(response.headers.get('strict-transport-security'), null);
  }
});
