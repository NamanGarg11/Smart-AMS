import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Lecture } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';

describe('safe request error reporting', { concurrency: false }, () => {
  const f = fixtures();
  const input = { lectureNumber: '88', lectureName: 'Synthetic Physics', subject: 'Physics',
    class: 'BSc', section: 'A', date: '2026-11-29', startTime: '09:00', endTime: '10:00' };

  for (const action of ['create', 'detail', 'update', 'delete']) {
    test(`${action} lecture failures omit private driver fields and correlate logs to the request ID`, async t => {
      const lecture = await f.lecture();
      const privateValue = 'synthetic-private-student-password-qr-value';
      const error = Object.assign(new Error(privateValue), { code: 121, details: { input: privateValue } });
      const logged = [];
      t.mock.method(console, 'error', (...args) => logged.push(args));
      t.mock.method(Lecture, action === 'create' ? 'create' : action === 'detail' ? 'findById' : 'findOneAndUpdate', async () => { throw error; });
      const client = f.clients.get(f.teacher.id);
      const response = await fetch(f.url + '/api/lectures' + (action === 'create' ? '' : '/' + lecture.id), {
        method: { create: 'POST', detail: 'GET', update: 'PUT', delete: 'DELETE' }[action],
        headers: { Origin: 'http://127.0.0.1:3000', Cookie: client.cookie, 'X-CSRF-Token': client.csrf,
          'Content-Type': 'application/json', 'X-Request-ID': privateValue },
        ...(action === 'create' ? { body: JSON.stringify({ ...input, lectureNumber: '89' }) } :
          action === 'update' ? { body: JSON.stringify({ lectureName: 'Updated Synthetic Physics' }) } : {}),
      });
      const body = await response.json();
      assert.equal(response.status, 500);
      assert.equal(body.success, false);
      assert.equal(JSON.stringify([body, logged]).includes(privateValue), false);
      const id = response.headers.get('x-request-id');
      assert.match(id, /^[0-9a-f-]{36}$/);
      assert.notEqual(id, privateValue);
      assert.equal(logged.length, 1);
      assert.equal(logged[0][1].requestId, id);
      assert.equal(logged[0][1].code, 121);
      assert.deepEqual(Object.keys(logged[0][1]).sort(), ['code', 'requestId']);
    });
  }
});
