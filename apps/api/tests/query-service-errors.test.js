import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Attendance, Lecture } from '../src/models/index.js';
import { fixtures } from './helpers/fixture.js';

describe('query service unexpected storage errors over real HTTP', { concurrency: false }, () => {
  const f = fixtures();
  const cases = [
    ['student history', Attendance, 'aggregate', () => '/api/attendance/student', 'student', 'Error fetching attendance records'],
    ['teacher report', Lecture, 'aggregate', () => '/api/attendance/report', 'teacher', 'Error generating attendance report'],
    ['planner', Attendance, 'aggregate', () => '/api/attendance/planner?targetPercent=75', 'student', 'Unable to calculate attendance forecast'],
    ['lecture roster', Lecture, 'findById', row => `/api/attendance/lecture/${row.id}`, 'teacher', 'Error fetching lecture attendance'],
    ['audit history', Lecture, 'findById', row => `/api/attendance/lecture/${row.id}/student/${f.student.id}/audit`, 'teacher', 'Unable to load attendance audit'],
  ];
  for (const [name, model, method, path, user, message] of cases) {
    test(`${name} keeps database status and private messages behind a generic failure`, async t => {
      t.mock.method(console, 'error', () => {});
      const lecture = await f.lecture();
      t.mock.method(model, method, () => {
        throw Object.assign(new Error('Synthetic private database details'), { status: 403 });
      });
      const result = await f.request(path(lecture), { user: f[user] });
      assert.equal(result.status, 500);
      assert.deepEqual(result.body, { success: false, message });
      assert.equal(JSON.stringify(result.body).includes('private database'), false);
    });
  }
});
