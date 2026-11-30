// Internal recipes only: the public CLI exposes the fixed baseline, never arbitrary targets.
export const baselineVolume = Object.freeze({ users: 10000, lectures: 100000, attendances: 1000000,
  archiveCohorts: 449, archiveStudents: 20 });

export function fixtureId(kind, index) {
  return (kind === 'lecture' ? 'ba' : 'bb') + index.toString(16).padStart(22, '0');
}

function placement(index, profile, classes, students) {
  const live = index % 5 === 0;
  const archiveIndex = Math.floor(index / 5) * 4 + index % 5 - 1;
  const cohort = live ? Math.floor(index / 5) % classes : classes +
    (archiveIndex % 10 < 6 ? archiveIndex % Math.min(45, profile.archiveCohorts) : archiveIndex % profile.archiveCohorts);
  const rosterSize = live ? students : profile.archiveStudents;
  const cycle = Math.floor(index / (classes * 5));
  const weight = Math.floor([0, 5, 15, 20][(index + cycle) % 4] * Math.min(20, rosterSize) / 20);
  return { index, live, cohort, rosterSize, weight, offset: (index * 7 + cycle * 11) % rosterSize };
}

export function* volumeRecipe(profile, counts, classes, students) {
  const lectures = profile.lectures - counts.lectures, target = profile.attendances - counts.attendances;
  if (profile.users !== counts.users + profile.archiveCohorts * profile.archiveStudents || lectures < 1 || target < 0) {
    throw new Error('Invalid internal volume recipe');
  }
  let totalWeight = 0;
  for (let n = 0; n < lectures; n++) totalWeight += placement(n, profile, classes, students).weight;
  if (target > totalWeight) throw new Error('Volume attendance exceeds recipe capacity');
  let cumulative = 0, allocated = 0;
  for (let n = 0; n < lectures; n++) {
    const row = placement(n, profile, classes, students);
    cumulative += row.weight;
    const next = Math.floor(cumulative * target / totalWeight);
    yield { ...row, attendees: next - allocated };
    allocated = next;
  }
}

export function* boundedBatches(rows, size) {
  if (!Number.isInteger(size) || size < 1 || size > 1000) throw new Error('Invalid fixture batch size');
  let batch = [];
  for (const row of rows) {
    batch.push(row);
    if (batch.length === size) { yield batch; batch = []; }
  }
  if (batch.length) yield batch;
}

export function assertBaselineSpace(stats) {
  const freeBytes = stats.bavail * stats.bsize;
  if (freeBytes < 5 * 1024 ** 3) throw Object.assign(new Error('Insufficient free disk for baseline fixture'), { code: 'BASELINE_DISK_SPACE' });
  return freeBytes;
}
