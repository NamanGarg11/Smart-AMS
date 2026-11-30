import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planAttendance } from '../src/utils/attendancePlanner.ts';

test('planner uses exact rational arithmetic for safe misses and attended recovery', () => {
  const cases = [
    { a: 8, t: 10, r: '75', misses: 0, recovery: 0 },
    { a: 9, t: 10, r: '75', misses: 2, recovery: 0 },
    { a: 7, t: 10, r: '75', misses: 0, recovery: 2 },
    { a: 0, t: 10, r: '75', misses: 0, recovery: 30 },
    { a: 1, t: 3, r: '33.33', misses: 0, recovery: 0 },
    { a: 1, t: 3, r: '33.34', misses: 0, recovery: 1 },
    { a: 3, t: 4, r: '100', misses: 0, recovery: null },
    { a: 4, t: 4, r: '100', misses: 0, recovery: 0 },
    { a: 999999, t: 1000000, r: '99.99', misses: 99, recovery: 0 },
  ];
  for (const { a, t, r, misses, recovery } of cases) {
    const result = planAttendance({ attended: a, total: t, targetPercent: r });
    assert.equal(result.maxAdditionalMisses, misses, `${a}/${t} at ${r}`);
    assert.equal(result.recoveryClasses, recovery, `${a}/${t} at ${r}`);
  }
});

test('remaining classes are an optional hypothetical bound, never history', () => {
  const eligible = planAttendance({ attended: 9, total: 10, targetPercent: '75', remainingClasses: '1' });
  assert.equal(eligible.maxAdditionalMisses, 1);
  assert.equal(eligible.remainingClasses, 1);
  const recovery = planAttendance({ attended: 7, total: 10, targetPercent: '75', remainingClasses: '1' });
  assert.equal(recovery.canReachTargetWithinScenario, false);
  assert.equal(recovery.recoveryClasses, 2);
  assert.equal(planAttendance({ attended: 7, total: 10, targetPercent: '75' }).canReachTargetWithinScenario, null);
});

test('no history and incomplete coverage withhold safe-miss advice', () => {
  const empty = planAttendance({ attended: 0, total: 0, targetPercent: '75' });
  assert.equal(empty.status, 'no_history');
  assert.equal(empty.maxAdditionalMisses, null);
  const unknown = planAttendance({ attended: 9, total: 10, targetPercent: '75', hasUnknownHistory: true });
  assert.equal(unknown.status, 'incomplete_history');
  assert.equal(unknown.maxAdditionalMisses, null);
  assert.equal(unknown.recoveryClasses, null);
});

test('planner rejects invalid thresholds, hypothetical counts and inconsistent historical counts', () => {
  for (const targetPercent of [undefined, null, 75, ['75'], ['75', '80'], '0', '100.01', '-1', 'NaN', '7e1', '75.001', {}, '']) {
    assert.throws(() => planAttendance({ attended: 1, total: 2, targetPercent }), error => error.status === 400);
  }
  for (const remainingClasses of [null, 1, ['1'], ['1', '2'], '-1', '1.1', '1000001', {}, 'NaN']) {
    assert.throws(() => planAttendance({ attended: 1, total: 2, targetPercent: '75', remainingClasses }), error => error.status === 400);
  }
  assert.throws(() => planAttendance({ attended: 3, total: 2, targetPercent: '75' }));
});

test('invalid JavaScript history retains the planner validation error', () => {
  for (const history of [{ attended: '1', total: 2 }, { attended: 1, total: '2' },
    { attended: 0.5, total: 2 }, { attended: 1, total: Number.MAX_SAFE_INTEGER + 1 },
    { attended: -1, total: 2 }]) {
    assert.throws(() => planAttendance({ ...history, targetPercent: '75' }), {
      status: 400,
      message: 'Enter a target between 0.01 and 100 percent and a whole remaining-class count from 0 to 1000000',
    });
  }
});
