import test from 'node:test';
import assert from 'node:assert/strict';
import { baselineVolume, volumeRecipe, boundedBatches, fixtureId } from '../scripts/performance/volume.js';

test('baseline arithmetic is exact and streams deterministic unique lectures with aligned rosters', () => {
  assert.deepEqual(baselineVolume, { users: 10000, lectures: 100000, attendances: 1000000, archiveCohorts: 449, archiveStudents: 20 });
  const counts = { users: 1020, lectures: 60, attendances: 1500 };
  const seen = new Set(), distribution = new Map();
  let attendance = 0, live = 0, zero = 0;
  for (const row of volumeRecipe(baselineVolume, counts, 20, 50)) {
    const id = fixtureId('lecture', row.index).toString();
    assert.ok(!seen.has(id)); seen.add(id);
    assert.ok(row.attendees >= 0 && row.attendees <= row.rosterSize);
    assert.ok(row.offset >= 0 && row.offset < row.rosterSize);
    assert.equal(new Set(Array.from({ length: row.attendees }, (_, n) => (row.offset + n) % row.rosterSize)).size, row.attendees);
    if (row.live) live++;
    if (!row.attendees) zero++;
    distribution.set(row.cohort, (distribution.get(row.cohort) || 0) + 1);
    attendance += row.attendees;
  }
  assert.equal(seen.size + counts.lectures, baselineVolume.lectures);
  assert.equal(attendance + counts.attendances, baselineVolume.attendances);
  assert.ok(live > 19000 && live < 21000);
  assert.ok(zero > 20000);
  assert.equal(distribution.size, 469);
  assert.ok(Math.max(...distribution.values()) > Math.min(...distribution.values()) * 5);
  assert.notEqual(fixtureId('lecture', 0).toString(), fixtureId('user', 0).toString());
});

test('stream batches retain only a bounded chunk and reject oversized settings', () => {
  assert.deepEqual([...boundedBatches((function* () { for (let n = 0; n < 7; n++) yield n; })(), 3)], [[0, 1, 2], [3, 4, 5], [6]]);
  for (const size of [0, 1001]) assert.throws(() => [...boundedBatches([], size)]);
});

test('each live cohort varies historical attendance and rotates through its entire roster', () => {
  const cohorts = Array.from({ length: 20 }, () => ({ rates: new Set(), members: new Set() }));
  for (const row of volumeRecipe(baselineVolume, { users: 1020, lectures: 60, attendances: 1500 }, 20, 50)) {
    if (!row.live) continue;
    cohorts[row.cohort].rates.add(row.attendees);
    for (let n = 0; n < row.attendees; n++) cohorts[row.cohort].members.add((row.offset + n) % row.rosterSize);
  }
  for (const cohort of cohorts) {
    assert.ok(cohort.rates.size >= 4);
    assert.equal(cohort.members.size, 50);
  }
});
