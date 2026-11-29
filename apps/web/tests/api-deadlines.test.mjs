import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay, setImmediate as nextTurn } from 'node:timers/promises';

let sequence = 0;
const client = async () => (await import(`../src/lib/api.ts?deadline=${++sequence}`)).api;
const response = (config, data = {}) => ({ config, data, headers: {}, status: 200, statusText: 'OK' });
const boundedFailure = promise => Promise.race([promise.catch(error => error), delay(1000, { code: 'STILL_WAITING' })]);

test('a CSRF wait consumes the mutation budget and a timed-out caller never dispatches later', async () => {
  const api = await client();
  let release = () => {}, marks = 0;
  api.defaults.adapter = config => {
    if (config.url === '/api/auth/csrf') return new Promise(resolve => { release = () => resolve(response(config, { data: { csrfToken: 'C'.repeat(43) } })); });
    marks++; return Promise.resolve(response(config, { success: true }));
  };
  const mutation = api.post('/api/attendance/mark', { qrData: 'synthetic' }, { timeout: 25 });
  try {
    const failure = await boundedFailure(mutation);
    assert.equal(failure.code, 'ECONNABORTED');
    assert.match(failure.message, /Session verification timed out/);
    assert.equal(marks, 0);
    release(); await nextTurn();
    assert.equal(marks, 0);
  } finally { release(); await mutation.catch(() => {}); }
});

test('cancelling one waiting caller preserves the single bootstrap for another caller', async () => {
  const api = await client();
  let release = () => {}, bootstraps = 0, started;
  const bootstrapped = new Promise(resolve => { started = resolve; });
  const sent = [];
  api.defaults.adapter = config => {
    if (config.url === '/api/auth/csrf') {
      bootstraps++; started();
      return new Promise(resolve => { release = () => resolve(response(config, { data: { csrfToken: 'C'.repeat(43) } })); });
    }
    sent.push(config.url);
    assert.equal(config.headers.get('X-CSRF-Token'), 'C'.repeat(43));
    return Promise.resolve(response(config, { success: true }));
  };
  const controller = new AbortController();
  const first = api.post('/cancelled', {}, { signal: controller.signal, timeout: 1000 });
  const second = api.post('/remaining', {}, { timeout: 1000 });
  try {
    await bootstrapped; controller.abort();
    const failure = await boundedFailure(first);
    assert.equal(failure.code, 'ERR_CANCELED');
    assert.equal(bootstraps, 1);
    release(); await second;
    assert.deepEqual(sent, ['/remaining']);
  } finally { release(); await Promise.allSettled([first, second]); }
});

test('dispatch uses the remaining budget and direct requests cannot opt into an infinite timeout', async () => {
  const api = await client();
  let remaining;
  api.defaults.adapter = async config => {
    assert.ok(config.timeout > 0 && config.timeout <= 10000);
    if (config.url === '/api/auth/csrf') {
      await delay(30);
      return response(config, { data: { csrfToken: 'C'.repeat(43) } });
    }
    if (config.url === '/mutation') remaining = config.timeout;
    return response(config);
  };
  await api.post('/mutation', {}, { timeout: 1000 });
  assert.ok(remaining > 0 && remaining < 1000);
  await api.get('/direct', { timeout: 0 });
});

test('an already-cancelled mutation never starts a CSRF bootstrap', async () => {
  const api = await client();
  let calls = 0;
  api.defaults.adapter = async config => { calls++; return response(config, { data: { csrfToken: 'C'.repeat(43) } }); };
  const controller = new AbortController(); controller.abort();
  await assert.rejects(api.post('/mutation', {}, { signal: controller.signal }), { code: 'ERR_CANCELED' });
  assert.equal(calls, 0);
});
