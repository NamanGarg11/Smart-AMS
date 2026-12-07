import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Lecture } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';

describe('lecture transport errors after service extraction', { concurrency: false }, () => {
  const f = fixtures();
  test('status-bearing storage failures keep generic responses without exposing private errors', async t => {
    t.mock.method(console, 'error', () => {});
    const row = await f.lecture();
    const body = { lectureNumber: 'private-error', lectureName: 'Physics', subject: 'Science', class: 'BSc',
      section: 'A', date: '2026-12-01', startTime: '09:00', endTime: '10:00' };
    for (const [method, path, modelMethod, message, submitted] of [
      ['POST', '/api/lectures', 'findOne', 'Error creating lecture', body],
      ['GET', `/api/lectures/${row.id}`, 'findById', 'Error fetching lecture'],
      ['PUT', `/api/lectures/${row.id}`, 'findById', 'Error updating lecture', { subject: 'Math' }],
      ['DELETE', `/api/lectures/${row.id}`, 'findById', 'Error deleting lecture'],
      ['POST', `/api/lectures/${row.id}/start-qr`, 'findById', 'Unable to start QR session'],
    ]) {
      const stub = t.mock.method(Lecture, modelMethod, () => {
        throw Object.assign(new Error('private synthetic storage detail'), { status: 422, errors: ['private synthetic validation detail'] });
      });
      try {
        const client = f.clients.get(f.teacher.id);
        const response = await fetch(f.url + path, { method,
          headers: { Origin: 'http://127.0.0.1:3000', Cookie: client.cookie,
            'X-CSRF-Token': client.csrf, 'Content-Type': 'application/json' },
          ...(submitted === undefined ? {} : { body: JSON.stringify(submitted) }) });
        assert.equal(response.status, 500, path);
        const result = await response.json();
        assert.equal(result.success, false);
        assert.equal(result.message, message);
        assert.equal('errors' in result, false);
        assert.equal(JSON.stringify(result).includes('private'), false);
        if (path.endsWith('/start-qr')) assert.equal('requestId' in result, false);
        else assert.equal(result.requestId, response.headers.get('x-request-id'));
      } finally { stub.mock.restore(); }
    }
  });
});
