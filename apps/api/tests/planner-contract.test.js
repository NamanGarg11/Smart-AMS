import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, test } from 'node:test';
import mongoose from 'mongoose';
import { Attendance } from '../src/models/index.js';
import { createApp } from '../src/app.js';
import { fixtures } from './helpers/fixture.js';
import { plannerResponses } from '../scripts/planner-contract.js';

describe('public planner wire contract against real HTTP responses', { concurrency: false }, () => {
  const f = fixtures({ failpoints: true });
  const request = async ({ query = '?targetPercent=75', user = f.student, url = f.url, headers = {}, privacy = true } = {}) => {
    // Deliberately omit Origin and CSRF: the cookie alone authorizes this safe GET.
    const response = await fetch(url + '/api/attendance/planner' + query, {
      headers: { ...(user ? { Cookie: f.clients.get(user.id).cookie } : {}), ...headers },
    });
    const body = await response.json();
    const validate = plannerResponses[response.status];
    assert.ok(validate, `Undocumented HTTP ${response.status}`);
    assert.equal(validate(body), true, JSON.stringify(validate.errors));
    assert.ok(response.headers.get('x-request-id'));
    if (privacy) {
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    }
    return { response, body };
  };
  const completed = async ({ attended = true, subject = 'Physics' } = {}) => {
    const l = await f.lecture({ status: 'completed', subject, rosterFrozenAt: new Date(),
      roster: [{ studentId: f.student._id, name: f.student.name, employeeId: f.student.employeeId, email: f.student.email }] });
    if (attended) await Attendance.create({ studentId: f.student._id, studentName: f.student.name,
      studentEmployeeId: f.student.employeeId, lectureId: l._id, lectureName: l.lectureName,
      class: l.class, section: l.section, teacherId: l.teacherId, teacherName: l.teacherName,
      qrSessionId: randomUUID(), status: 'late' });
  };

  for (const status of ['no_history', 'at_target', 'below_target', 'unreachable', 'incomplete_history']) {
    test(`${status} is a valid public response without private history documents`, async () => {
      if (status !== 'no_history') await completed();
      if (['below_target', 'unreachable'].includes(status)) await completed({ attended: false });
      if (status === 'incomplete_history') await f.lecture({ status: 'completed' });
      const { response, body } = await request({ query: '?targetPercent=' + (status === 'unreachable' ? '100' : '75') });
      assert.equal(response.status, 200);
      assert.equal(body.data.forecast.status, status);
      assert.equal(body.data.forecast.remainingClasses, null);
      if (['no_history', 'incomplete_history'].includes(status)) {
        assert.equal(body.data.forecast.maxAdditionalMisses, null);
        assert.equal(body.data.forecast.recoveryClasses, null);
      }
      // A malformed transport DTO, unsupported status or accidental identity leak
      // must fail the same validator used for the real HTTP response above.
      for (const change of [forecast => { delete forecast.forecastOnly; },
        forecast => { forecast.status = 'allowed_to_skip'; }, forecast => { forecast.studentId = 'private'; }]) {
        const malformed = structuredClone(body);
        change(malformed.data.forecast);
        assert.equal(plannerResponses[200](malformed), false);
      }
    });
  }

  test('real query boundaries preserve leading zeros, literal subject whitespace and ignored keys', async () => {
    await completed({ subject: 'Physics.*' });
    await completed({ attended: false, subject: 'Physics' });
    const { body } = await request({ query: '?targetPercent=075.00&remainingClasses=0000001&subject=physics.%2A&studentId=ignored&attended=999&total=999&page=invalid' });
    assert.equal(body.data.forecast.targetPercent, 75);
    assert.equal(body.data.forecast.remainingClasses, 1);
    assert.equal(body.data.forecast.totalClasses, 1);
    assert.equal(body.data.forecast.attendedClasses, 1);
    const spaced = await request({ query: '?targetPercent=75&subject=%20physics.%2A%20' });
    assert.equal(spaced.body.data.forecast.totalClasses, 0, 'the API does not trim subject query whitespace');
    assert.equal((await request({ query: '?targetPercent=000.01&remainingClasses=1000000&subject=' })).response.status, 200);
    for (const query of ['', '?targetPercent=0', '?targetPercent=100.01', '?targetPercent=75&remainingClasses=1000001',
      '?targetPercent=75&targetPercent=80', '?targetPercent=75&subject=a&subject=b', '?targetPercent=75&remainingClasses=',
      '?targetPercent=75&remainingClasses=1&remainingClasses=2', '?targetPercent=75&subject=' + 'x'.repeat(101)]) {
      assert.equal((await request({ query })).response.status, 400, query);
    }
  });

  test('missing cookie, non-student and disallowed Origin use their actual error envelopes', async () => {
    assert.equal((await request({ user: null })).response.status, 401);
    assert.equal((await request({ user: f.teacher })).response.status, 403);
    const denied = await request({ headers: { Origin: 'https://disallowed.example' }, privacy: false });
    assert.equal(denied.response.status, 403);
    assert.equal(denied.response.headers.get('cache-control'), null);
    assert.equal(denied.response.headers.get('x-robots-tag'), null);
  });

  test('quota and readiness errors preserve Retry-After and the session', async t => {
    const now = Date.now();
    t.mock.method(Date, 'now', () => now);
    await request();
    await mongoose.connection.collection('requestcounters').updateMany({}, { $set: { count: 180 } });
    const limited = await request();
    assert.equal(limited.response.status, 429);
    assert.match(limited.response.headers.get('retry-after'), /^[1-9][0-9]*$/);
    assert.equal(limited.response.headers.get('set-cookie'), null);
    f.app.locals.draining = true;
    try {
      const unavailable = await request();
      assert.equal(unavailable.response.status, 503);
      assert.equal(unavailable.response.headers.get('retry-after'), '1');
    } finally { f.app.locals.draining = false; }
  });

  test('counter failures return the canonical 503 without private driver details', async t => {
    t.mock.method(console, 'error', () => {});
    await mongoose.connection.db.command({ collMod: 'requestcounters', validator: { count: { $lt: 0 } }, validationLevel: 'strict' });
    try {
      const result = await request();
      assert.equal(result.response.status, 503);
      assert.equal(result.response.headers.get('retry-after'), '1');
      assert.equal(result.response.headers.get('set-cookie'), null);
    } finally { await mongoose.connection.db.command({ collMod: 'requestcounters', validator: {} }); }
  });

  test('planner storage failure and budget expiry keep their distinct request ID shapes', async t => {
    t.mock.method(console, 'error', () => {});
    const admin = mongoose.connection.getClient().db('admin');
    await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data: { failCommands: ['aggregate'], errorCode: 2 } });
    const failed = await request();
    assert.equal(failed.response.status, 500);
    assert.equal('requestId' in failed.body, false);
    const server = createApp({ API_REQUEST_TIMEOUT_MS: '100' }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 },
        data: { failCommands: ['aggregate'], blockConnection: true, blockTimeMS: 350 } });
      const expired = await request({ url: `http://127.0.0.1:${server.address().port}` });
      assert.equal(expired.response.status, 504);
      assert.equal(expired.body.requestId, expired.response.headers.get('x-request-id'));
      await delay(400); // Let the already-dispatched synthetic read settle before teardown.
    } finally {
      await admin.command({ configureFailPoint: 'failCommand', mode: 'off' });
      await new Promise(resolve => server.close(resolve));
    }
  });
});
