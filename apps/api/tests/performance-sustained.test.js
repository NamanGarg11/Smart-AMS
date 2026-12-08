import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSustainedOptions, sustainedProfile, runPhase, RouteLedger, studentJourney, validCapture } from '../scripts/performance/sustained.js';

test('release exercise has fixed ramp, 1000 active identities, full hold and initial 200RPS interval', () => {
  const p = sustainedProfile('sustained');
  assert.equal(p.users, 1000);
  assert.equal(p.rampMs, 120000);
  assert.equal(p.lossAfterMs, 17000);
  assert.equal(p.recoverAfterMs, 32000);
  assert.equal(p.phases.reduce((sum, phase) => sum + phase.durationMs, 0), 3600000);
  assert.deepEqual(p.phases.map(phase => [phase.durationMs, phase.studentRps + phase.teacherRps]), [[60000, 200], [900000, 200], [2640000, 50]]);
  assert.deepEqual(p.phases.map(phase => phase.classification), ['controlled-failure', 'clean-validation', 'remaining-hold']);
  assert.equal(p.phases[0].thinkTimeMs, 1000000 / 196);
  assert.equal(sustainedProfile('smoke').users, 4);
});

test('opt in requires explicit profile and cannot target live resources or customize sustained duration', () => {
  assert.equal(parseSustainedOptions(['--profile=sustained', '--volume=baseline']).volume, 'baseline');
  for (const args of [[], ['--profile=sustained', '--duration=100'], ['--profile=smoke', '--volume=baseline'],
    ['--profile=sustained', '--profile=sustained'], ['--profile=matrix', '--target=http://localhost'], ['--profile=other']]) {
    assert.throws(() => parseSustainedOptions(args));
  }
});

test('phase scheduler keeps offered denominators, route mix, identity visits and cancellation with a fake clock', async () => {
  let clock = 0;
  const seen = [];
  const sleepers = []; let finished = false;
  const running = runPhase({ durationMs: 1000, studentRps: 8, teacherRps: 2, users: 4, teachers: 1,
    now: () => clock, sleep: ms => new Promise(resolve => sleepers.push({ at: clock + ms, resolve })),
    dispatch: async event => { seen.push(event); } }).then(result => { finished = true; return result; });
  while (!finished) {
    for (let n = 0; n < 20; n++) await Promise.resolve();
    sleepers.sort((a, b) => a.at - b.at);
    if (sleepers.length) { const next = sleepers.shift(); clock = next.at; next.resolve(); }
  }
  const run = await running;
  assert.equal(clock, 1000);
  assert.equal(run.student.offered, 8);
  assert.equal(run.teacher.offered, 2);
  assert.equal(seen.filter(e => e.role === 'student').length, 8);
  assert.deepEqual(seen.filter(e => e.role === 'student').slice(0, 4).map(e => e.journey),
    ['profile', 'attendance', 'lectures', 'scan']);
  assert.equal(new Set(seen.filter(e => e.role === 'student').map(e => e.identity)).size, 4);
  assert.deepEqual(Array.from({ length: 5 }, (_, n) => studentJourney(n)), ['profile', 'attendance', 'lectures', 'scan', 'profile']);
  const controller = new AbortController(); controller.abort();
  const stopped = await runPhase({ durationMs: 1000, studentRps: 8, teacherRps: 2, users: 4, teachers: 1,
    signal: controller.signal, dispatch: () => assert.fail('cancelled dispatch') });
  assert.equal(stopped.student.droppedCancelled, 8);
});

test('bounded route ledger distinguishes acceptance, replay, intentional expired rejection and failed offered work', () => {
  const ledger = new RouteLedger();
  ledger.add('scan', { status: 200, body: { success: true }, ms: 751 });
  ledger.add('scan', { status: 200, body: { success: true, alreadyMarked: true }, ms: 5 });
  ledger.add('scan', { status: 400, ms: 2, expired: true });
  ledger.add('scan', { transportError: true, ms: 10000 });
  const result = ledger.report().scan;
  assert.equal(result.acceptedNew, 1); assert.equal(result.replay, 1);
  assert.equal(result.rejectedExpired, 1); assert.equal(result.transportErrors, 1);
  assert.equal(result.acceptedLatencyMs.p95, 751);
  assert.equal(result.samples, 4);
  assert.equal(validCapture({ slot: 5 }, 36000, 60000), true);
  assert.equal(validCapture({ slot: 5 }, 42000, 60000), false);
});

test('route plans count every offered request, including whole cycles and boundary offsets', async () => {
  const { plannedRoutes } = await import('../scripts/performance/sustained.js');
  assert.deepEqual(plannedRoutes(8, 4, 0, 2), { profile: 2, attendance: 2, lectures: 2, scan: 2, display: 2 });
  assert.deepEqual(plannedRoutes(5, 4, 11, 1), { profile: 1, attendance: 2, lectures: 1, scan: 1, display: 1 });
});

test('new acceptance latency cannot be hidden by many fast replays', () => {
  const ledger = new RouteLedger();
  ledger.add('scan', { status: 200, body: { success: true }, ms: 900 });
  for (let n = 0; n < 100; n++) ledger.add('scan', { status: 200, body: { success: true, alreadyMarked: true }, ms: 1 });
  assert.equal(ledger.report().scan.newAcceptedLatencyMs.p95, 900);
});

test('activity gate requires every declared minute and every phase, including empty minutes', async () => {
  const { activityGate } = await import('../scripts/performance/sustained.js');
  const config = { users: 4, phases: [{ durationMs: 120000 }] };
  assert.equal(activityGate(config, [{ durationMs: 120000, elapsedMs: 120000, activeStudentIdentitiesPerMinute: { 0: 4, 1: 4 } }]), true);
  assert.equal(activityGate(config, [{ durationMs: 120000, elapsedMs: 120000, activeStudentIdentitiesPerMinute: { 0: 4 } }]), false);
  assert.equal(activityGate(config, []), false);
  assert.equal(activityGate(config, [{ durationMs: 120000, elapsedMs: 50000, activeStudentIdentitiesPerMinute: { 0: 4, 1: 4 } }]), false);
});

test('HTTP request deadlines count once as timeout and remain distinct from transport failure', () => {
  const ledger = new RouteLedger();
  ledger.add('profile', { status: 504, body: { code: 'REQUEST_TIMEOUT' }, timeout: true, ms: 3000 });
  ledger.add('profile', { status: 504, body: { code: 'REQUEST_TIMEOUT' }, ms: 3000 });
  ledger.add('profile', { timeout: true, transportError: true, ms: 10000 });
  assert.equal(ledger.report().profile.timeouts, 3);
  assert.equal(ledger.report().profile.requestTimeout504, 2);
  assert.equal(ledger.report().profile.transportErrors, 1);
  assert.equal(ledger.report().profile.rejectedOther, 0);
});

test('failure metadata retains aggregate seed evidence and excludes fixture secrets and raw errors', async () => {
  const { fixtureMetadata, failureReport } = await import('../scripts/performance/report.js');
  const fixture = fixtureMetadata({ counts: { users: 10000, lectures: 100000, attendances: 1000000 },
    definition: { profile: 'baseline', liveStudents: 1000, email: 'private@example.com' },
    referenceAudit: { full: true, invalidAttendance: 0 }, seedElapsedMs: 5000,
    historyDistribution: { liveStudentAttendance: { samples: 20, min: 10 } },
    storageBeforeLoad: { dataSizeBytes: 123 }, password: 'secret', groups: [{ email: 'private@example.com' }] });
  const report = failureReport({ profile: 'sustained', stage: 'synthetic_seed', elapsedMs: 12000,
    resourceGuard: 'OWNED_RESOURCE_BUDGET', fixtures: [fixture], routes: { profile: { samples: 2 } },
    progress: { users: 2000, lectures: 400, attendances: 600, elapsedMs: 2000 },
    error: { code: 'SEED_CANCELLED', message: 'secret mongodb://credentials@example.com' } });
  assert.equal(report.fixtureSetups[0].fixtureCountsBeforeLoad.users, 10000);
  assert.equal(report.fixtureSetups[0].fixtureSeedElapsedMs, 5000);
  assert.equal(report.fixtureSetups[0].fixtureReferenceAudit.full, true);
  assert.equal(report.resourceGuard, 'OWNED_RESOURCE_BUDGET');
  assert.equal(report.partialRoutes.profile.samples, 2);
  assert.equal(report.seedProgress.users, 2000);
  assert.doesNotMatch(JSON.stringify(report), /private|secret|mongodb:|password|groups|email/);
  assert.equal(report.releaseCapacityProven, false);
});

test('output preflight refuses existing files and dangling symlinks without overwriting', async () => {
  const { preflightOutput } = await import('../scripts/performance/report.js');
  const { mkdtemp, writeFile, symlink, rm, readFile } = await import('node:fs/promises');
  const dir = await mkdtemp('/tmp/sih-perf-output-test-');
  try {
    await writeFile(dir + '/exists', 'keep'); await symlink(dir + '/absent', dir + '/link');
    await assert.rejects(() => preflightOutput(dir + '/exists'), { code: 'OUTPUT_ALREADY_EXISTS' });
    await assert.rejects(() => preflightOutput(dir + '/link'), { code: 'OUTPUT_ALREADY_EXISTS' });
    await preflightOutput(dir + '/new'); assert.equal(await readFile(dir + '/exists', 'utf8'), 'keep');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('raw diagnostic driver inactivity bound exceeds the full-audit server bound and recovery limits stay fixed', async () => {
  const { fixtureClientLimits } = await import('../scripts/performance/config.js');
  assert.deepEqual(fixtureClientLimits(), { maxPoolSize: 5, serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000, waitQueueTimeoutMS: 1000, socketTimeoutMS: 150000 });
  assert.equal(fixtureClientLimits({ recovery: true }).socketTimeoutMS, 10000);
  assert.equal(fixtureClientLimits({ recovery: true, volume: 'baseline' }).socketTimeoutMS, 125000);
});


test('clean validation requires the complete healthy recovered 15-minute offered mix and budgets', async () => {
  const { cleanValidationGate } = await import('../scripts/performance/sustained.js');
  const phase = { classification: 'clean-validation', durationMs: 900000, elapsedMs: 900001, studentRps: 196, teacherRps: 4,
    healthyBackendAtStart: true, healthyBackendAtEnd: true,
    schedules: { student: { offered: 176400, dispatched: 176400 }, teacher: { offered: 3600, dispatched: 3600 } },
    routes: Object.fromEntries(['profile', 'attendance', 'lectures', 'scan', 'display'].map(route => [route,
      { offered: route === 'display' ? 3600 : 44100, samples: route === 'display' ? 3600 : 44100, failureFractionOfOffered: 0, acceptedLatencyMs: { p95: route === 'scan' ? 750 : 500 } }])) };
  assert.equal(cleanValidationGate([phase]), true);
  for (const change of [{ healthyBackendAtStart: false }, { elapsedMs: 899999 }, { classification: 'controlled-failure' },
    { schedules: { ...phase.schedules, student: { offered: 176400, dispatched: 176399 } } },
    { routes: { ...phase.routes, scan: { ...phase.routes.scan, failureFractionOfOffered: 0.001 } } },
    { routes: { ...phase.routes, profile: { ...phase.routes.profile, acceptedLatencyMs: { p95: 501 } } } }]) {
    assert.equal(cleanValidationGate([{ ...phase, ...change }]), false);
  }
  assert.equal(cleanValidationGate([]), false);
  const config = sustainedProfile('sustained');
  const phases = config.phases.map(p => ({ ...p, elapsedMs: p.durationMs, activeStudentIdentitiesPerMinute:
    Object.fromEntries(Array.from({ length: p.durationMs / 60000 }, (_, minute) => [minute, 1000])) }));
  const { activityGate } = await import('../scripts/performance/sustained.js');
  assert.equal(activityGate(config, phases), true);
  delete phases[1].activeStudentIdentitiesPerMinute[14];
  assert.equal(activityGate(config, phases), false);
});

test('heartbeat progress retains bounded aggregate fields and only completed fixed phases without secrets', async () => {
  const { heartbeatProgress } = await import('../scripts/performance/report.js');
  const result = heartbeatProgress({ scan: { samples: 10, acceptedNew: 4, replay: 5, rejectedExpired: 1,
    timeouts: 0, acceptedLatencyMs: { p95: 30 }, newAcceptedLatencyMs: { p95: 70 }, body: { token: 'secret' },
    statuses: { 'secret-user-id': 1 } }, 'secret-session-id': { samples: 99 } },
  [{ name: 'initial-controlled-failure', elapsedMs: 60001, offeredFailureBudgetPass: false, cleanValidationPass: null,
    sessionId: 'secret' }, { name: 'secret-phase', cleanValidationPass: true }]);
  assert.deepEqual(Object.keys(result.routes), ['scan']);
  assert.equal(result.routes.scan.acceptedNew, 4);
  assert.equal(result.routes.scan.replay, 5);
  assert.equal(result.routes.scan.acceptedP95Ms, 30);
  assert.equal(result.routes.scan.newAcceptedP95Ms, 70);
  assert.deepEqual(result.completedPhases, [{ name: 'initial-controlled-failure', elapsedMs: 60001,
    offeredFailureBudgetPass: false, cleanValidationPass: null }]);
  assert.doesNotMatch(JSON.stringify(result), /secret|token|sessionId|statuses|body/);
  assert.deepEqual(heartbeatProgress({}).completedPhases, []);
});


test('deterministic ramp offers each identity twice despite fractional wakeups and exposes quota-relevant counts', async () => {
  const { runRamp } = await import('../scripts/performance/sustained.js');
  let clock = 0; const counts = new Map();
  const result = await runRamp({ users: 1000, rampMs: 120000,
    now: () => clock, sleep: async ms => { clock += Math.max(0.01, ms - 0.17); },
    dispatch: async identity => { counts.set(identity, (counts.get(identity) || 0) + 1); } });
  assert.equal(counts.size, 1000); assert.equal(Math.max(...counts.values()), 2);
  assert.equal(result.dispatched, 2000);
  assert.deepEqual(result.identities, { offered: 1000, minOfferedPerIdentity: 2, maxOfferedPerIdentity: 2,
    dispatched: 1000, minDispatchedPerIdentity: 2, maxDispatchedPerIdentity: 2 });
  // The former wall-clock/modulo rule aliases even arrivals to account zero.
  const oldCounts = new Map();
  for (let n = 0; n < 2000; n++) {
    const elapsed = n * 60 + (n && n % 2 === 0 ? -0.17 : 0.03);
    const active = Math.min(1000, 1 + Math.floor(elapsed / 120));
    const identity = n % active; oldCounts.set(identity, (oldCounts.get(identity) || 0) + 1);
  }
  assert.equal(oldCounts.get(0), 1001);
});

test('continuous journeys interleave every four identities and preserve each student four-step cycle and offered totals', async () => {
  const { journeyFor, plannedRoutes } = await import('../scripts/performance/sustained.js');
  assert.deepEqual(Array.from({ length: 8 }, (_, n) => journeyFor(n, 1000)),
    ['profile', 'attendance', 'lectures', 'scan', 'profile', 'attendance', 'lectures', 'scan']);
  for (const identity of [0, 1, 2, 3, 999]) {
    const steps = Array.from({ length: 4 }, (_, cycle) => journeyFor(cycle * 1000 + identity, 1000));
    assert.equal(new Set(steps).size, 4);
  }
  assert.deepEqual(plannedRoutes(176400, 1000, 11760, 3600),
    { profile: 44100, attendance: 44100, lectures: 44100, scan: 44100, display: 3600 });
  // Initial scans are distributed over the first four visits; some fresh pairs
  // remain in the 17-second loss window instead of frontloading every scan.
  const firstScans = Array.from({ length: 1000 }, (_, identity) => {
    const cycle = Array.from({ length: 4 }, (_, n) => n).find(n => journeyFor(n * 1000 + identity, 1000) === 'scan');
    return (cycle * 1000 + identity) / 196 * 1000;
  });
  assert.equal(firstScans.filter(ms => ms >= 17000 && ms < 32000).length, 167);
  assert.ok(Math.max(...firstScans) < 60000);
});


test('cancelled ramp preserves planned offers while reporting no dispatched identities', async () => {
  const { runRamp } = await import('../scripts/performance/sustained.js');
  const controller = new AbortController(); controller.abort();
  const result = await runRamp({ users: 1000, rampMs: 120000, signal: controller.signal,
    dispatch: () => assert.fail('cancelled ramp dispatched') });
  assert.equal(result.offered, 2000); assert.equal(result.droppedCancelled, 2000);
  assert.deepEqual(result.identities, { offered: 1000, minOfferedPerIdentity: 2, maxOfferedPerIdentity: 2,
    dispatched: 0, minDispatchedPerIdentity: 0, maxDispatchedPerIdentity: 0 });
});
