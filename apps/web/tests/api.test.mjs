import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AxiosError } from 'axios';
import { api, authApi } from '../src/lib/api.ts';

test('late failure from an old session cannot invalidate a new login or replace its CSRF token', async () => {
  const previousWindow = globalThis.window;
  const previousAdapter = api.defaults.adapter;
  const events = new EventTarget();
  globalThis.window = events;
  let invalidations = 0;
  events.addEventListener('attendance-session-invalid', () => invalidations++);
  let releaseOld, started;
  const oldStarted = new Promise(resolve => { started = resolve; });
  const response = (config, data) => ({ config, data, headers: {}, status: 200, statusText: 'OK' });
  api.defaults.adapter = async config => {
    if (config.url === '/api/attendance/report') {
      started();
      return new Promise((resolve, reject) => { releaseOld = () => reject(new AxiosError('Old session expired', 'ERR_BAD_REQUEST', config, null,
        { ...response(config, {}), status: 401 })); });
    }
    if (config.url === '/api/auth/csrf') return response(config, { data: { csrfToken: 'A'.repeat(43) } });
    if (config.url === '/api/auth/login') return response(config, { data: { csrfToken: 'B'.repeat(43), user: { id: 'new-user' } } });
    if (config.url === '/api/attendance/mark') {
      assert.equal(config.headers.get('X-CSRF-Token'), 'B'.repeat(43));
      return response(config, { success: true });
    }
    throw new Error('Unexpected adapter request');
  };
  try {
    const old = api.get('/api/attendance/report').catch(error => error);
    await oldStarted;
    await authApi.login({ email: 'new@example.com', password: 'synthetic-password' });
    releaseOld(); await old;
    assert.equal(invalidations, 0);
    await api.post('/api/attendance/mark', { qrData: 'synthetic-qr' });
  } finally { api.defaults.adapter = previousAdapter; globalThis.window = previousWindow; }
});
