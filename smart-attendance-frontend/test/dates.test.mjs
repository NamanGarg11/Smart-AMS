import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attendanceDay } from '../src/lib/dates.ts';

test('attendance calendar days follow India across UTC midnight, month and year boundaries', () => {
  for (const [instant, expected] of [
    ['2026-11-28T18:29:59Z', '2026-11-28'], ['2026-11-28T18:30:00Z', '2026-11-29'],
    ['2026-12-31T19:00:00Z', '2027-01-01'], ['2026-02-28T23:00:00Z', '2026-03-01'],
  ]) assert.equal(attendanceDay(new Date(instant)), expected);
});
