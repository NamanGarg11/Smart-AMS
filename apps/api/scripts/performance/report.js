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

// Fixed aggregate keys only: never forward response bodies, identifiers or status-map keys.
export function heartbeatProgress(routes, completedPhases = []) {
  const knownRoutes = ['ramp/profile', 'profile', 'attendance', 'lectures', 'scan', 'display',
    ...[50, 100, 200].flatMap(size => ['normal', 'near-boundary', 'slow-mobile'].map(mode => `${size}/${mode}`)),
    'login/bootstrap', 'login/password', 'login/logout'];
  const counts = ['samples', 'completed', 'acceptedNew', 'replay', 'rejectedExpired', 'rejectedOther',
    'rateLimited429', 'unavailable503', 'requestTimeout504', 'timeouts', 'transportErrors'];
  const finite = value => Number.isFinite(value) ? value : null;
  return { routes: Object.fromEntries(knownRoutes.filter(name => routes[name]).map(name => {
    const row = routes[name];
    return [name, { ...Object.fromEntries(counts.map(field => [field, finite(row[field])])),
      acceptedP95Ms: finite(row.acceptedLatencyMs?.p95), newAcceptedP95Ms: finite(row.newAcceptedLatencyMs?.p95) }];
  })), completedPhases: completedPhases.filter(phase => ['initial-controlled-failure', 'clean-200rps-validation',
    'remaining-hold', 'smoke-only'].includes(phase.name)).slice(0, 4).map(phase => ({ name: phase.name,
    elapsedMs: finite(phase.elapsedMs), offeredFailureBudgetPass: phase.offeredFailureBudgetPass === true,
    cleanValidationPass: typeof phase.cleanValidationPass === 'boolean' ? phase.cleanValidationPass : null })) };
}
