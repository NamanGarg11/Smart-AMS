import { lstat, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
const numericTree = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    const safe = numericTree(item); return safe === undefined ? [] : [[key, safe]];
  }));
};
export function fixtureMetadata(fixture) {
  return { fixtureCountsBeforeLoad: numericTree(fixture.counts), fixtureSeedElapsedMs: fixture.seedElapsedMs,
    fixtureReferenceAudit: numericTree(fixture.referenceAudit), fixtureHistoryDistribution: numericTree(fixture.historyDistribution),
    fixtureStorageBeforeLoad: numericTree(fixture.storageBeforeLoad), historyDays: fixture.historyDays,
    fixtureDefinition: fixture.definition ? { ...numericTree(fixture.definition),
      profile: ['baseline', 'internal-miniature'].includes(fixture.definition.profile) ? fixture.definition.profile : 'small' } : null };
}
export function failureReport({ profile, stage, elapsedMs, resourceGuard, fixtures, routes, progress, error }) {
  return { schemaVersion: 1, classification: 'isolated-local-diagnostic-not-release-capacity', failed: true,
    profile: ['sustained', 'smoke', 'matrix', 'login-pressure'].includes(profile) ? profile : null,
    stage: /^[a-z_]{1,50}$/.test(stage) ? stage : 'unknown', elapsedMs,
    code: /^[A-Z_0-9]{1,50}$/.test(String(error?.code)) ? error.code : 'HARNESS_FAILED',
    resourceGuard, fixtureSetups: fixtures, seedProgress: numericTree(progress), partialRoutes: numericTree(routes), releaseCapacityProven: false };
}
export async function preflightOutput(path) {
  if (!path) return;
  await mkdir(dirname(path), { recursive: true });
  try { await lstat(path); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw Object.assign(new Error('Output already exists'), { code: 'OUTPUT_ALREADY_EXISTS' });
}
