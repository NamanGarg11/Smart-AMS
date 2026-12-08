import './isolate.js';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { mkdir, writeFile, statfs } from 'node:fs/promises';
import { dirname } from 'node:path';
import mongoose from 'mongoose';
import os from 'node:os';
import connectDB from '../../src/config/database.js';
import { issueSession } from '../../src/utils/browserSessions.js';
import { createOwnedDatabase, seedFixtures, reconcile } from './fixtures.js';
import { ownedRuntime } from './owned-runtime.js';
import { parseSustainedOptions, sustainedProfile, runPhase, RouteLedger, validCapture, plannedRoutes, activityGate, cleanValidationGate } from './sustained.js';
import { openArrivals } from './load.js';
import { processMetrics } from './process-metrics.js';
import { fixtureMetadata, failureReport, preflightOutput, heartbeatProgress } from './report.js';

const abort = new AbortController();
process.once('SIGINT', () => abort.abort()); process.once('SIGTERM', () => abort.abort());
const sessionHeaders = issued => ({ Cookie: 'attendance_session=' + issued.token, 'X-CSRF-Token': issued.csrfToken });
const check = (value, code) => { if (!value) throw Object.assign(new Error(code), { code }); };
let owned, runtime, result, output, stage = 'options', monitor, deadline;
const ledger = new RouteLedger(), resourceRows = new Map(), completedApiReports = [];
let monitoring = false, resourceGuard = null, mongoVersion = null, options, seedProgress;
const started = performance.now(), startedAt = new Date().toISOString(), fixtureSetups = [], partialMeasurement = {};
async function sampleResources() {
  if (monitoring || !owned) return; monitoring = true;
  try {
    let rss = process.memoryUsage().rss;
    for (const [kind, pid] of [['mongo', owned.mongoPid], ...(runtime?.children || []).map(entry => ['api', entry.child.pid])]) {
      const sample = await processMetrics(pid), key = `${kind}/${pid}`;
      const row = resourceRows.get(key) || { kind, pid, samples: 0, first: sample, maxRssBytes: 0 };
      row.samples++; row.last = sample; if (sample.available) row.lastAvailable = sample; row.maxRssBytes = Math.max(row.maxRssBytes, sample.rssBytes || 0);
      if (sample.available) rss += sample.rssBytes || 0;
      resourceRows.set(key, row);
    }
    const disk = await statfs(owned.directory);
    if (rss > 2 * 1024 ** 3 || disk.bavail * disk.bsize < 1024 ** 3) { resourceGuard = 'OWNED_RESOURCE_BUDGET'; abort.abort(); }
  } finally { monitoring = false; }
}
async function setup(options) {
  stage = 'owned_database'; owned = await createOwnedDatabase(options);
  await sampleResources(); monitor = setInterval(() => {
    const progress = heartbeatProgress(ledger.report(), (partialMeasurement.phaseReports || []).map(phase => ({
      name: phase.name, elapsedMs: phase.elapsedMs,
      offeredFailureBudgetPass: Object.values(phase.routes).every(route => route.failureFractionOfOffered !== null && route.failureFractionOfOffered < 0.001),
      cleanValidationPass: phase.classification === 'clean-validation' ? cleanValidationGate([phase]) : null })));
    process.stderr.write(JSON.stringify({ stage, heartbeat: true, elapsedMs: Math.round(performance.now() - started), ...progress }) + '\n');
    sampleResources().catch(() => { resourceGuard = 'RESOURCE_SAMPLE_FAILED'; abort.abort(); }); }, 30000);
  check(!abort.signal.aborted, resourceGuard || 'CANCELLED');
  mongoVersion = (await owned.db.admin().command({ buildInfo: 1, maxTimeMS: 5000 })).version;
  const setupIndex = fixtureSetups.length, seedStarted = performance.now();
  fixtureSetups.push({ fixtureCountsBeforeLoad: null, fixtureSeedElapsedMs: null });
  stage = 'synthetic_seed'; const fixture = await seedFixtures(owned, { ...options, signal: abort.signal,
    onMetadata: metadata => { fixtureSetups[setupIndex] = { ...metadata, fixtureSeedElapsedMs: performance.now() - seedStarted }; },
    onProgress: progress => { seedProgress = progress; fixtureSetups[setupIndex] = { ...fixtureSetups[setupIndex], ...fixtureMetadata({
      counts: { users: progress.users, lectures: progress.lectures, attendances: progress.attendances },
      seedElapsedMs: performance.now() - seedStarted }) }; } });
  fixtureSetups[setupIndex] = fixtureMetadata(fixture);
  check(!abort.signal.aborted, resourceGuard || 'CANCELLED');
  await connectDB(owned.uri); runtime = await ownedRuntime(owned);
  stage = 'two_api_startup'; await runtime.start(0); await runtime.start(1);
  for (const group of fixture.groups) {
    check(!abort.signal.aborted, resourceGuard || 'CANCELLED');
    group.teacherSession = sessionHeaders(await issueSession(group.teacher)); group.studentSessions = [];
    for (const student of group.students) {
      check(!abort.signal.aborted, resourceGuard || 'CANCELLED');
      group.studentSessions.push(sessionHeaders(await issueSession(student)));
    }
  }
  check(!abort.signal.aborted, 'CANCELLED');
  await sampleResources();
  return fixture;
}
async function startQr(groups) {
  for (const group of groups) {
    const response = await runtime.http(`/api/lectures/${group.lecture._id}/start-qr`, { method: 'POST', session: group.teacherSession });
    check(response.status === 200 && response.body?.success, 'QR_START');
    group.display = { ...response.body.data, capturedAt: Date.now() };
  }
}
const targetsFor = fixture => fixture.groups.flatMap(group => group.students.map((student, index) => ({ group, student,
  lecture: group.lecture, session: group.studentSessions[index] })));
const scanValidity = { offered: 0, capturedValid: 0, dispatchedValid: 0, completedValid: 0, acceptedNew: 0, replay: 0, rejected: 0 };
async function mark(target, attempts, capture = target.group.display, route = 'scan') {
  const scan = JSON.parse(capture.qrData), end = new Date(capture.endTime).getTime();
  scanValidity.offered++; scanValidity.capturedValid += Number(validCapture(scan, capture.capturedAt, end));
  scanValidity.dispatchedValid += Number(validCapture(scan, Date.now(), end));
  const response = await runtime.http('/api/attendance/mark', { method: 'POST', session: target.session, body: { qrData: capture.qrData } });
  response.expired = response.status === 400 && /expir/i.test(response.body?.message || '');
  scanValidity.completedValid += Number(validCapture(scan, Date.now(), end));
  if (response.status === 200) scanValidity[response.body.alreadyMarked ? 'replay' : 'acceptedNew']++;
  else scanValidity.rejected++;
  ledger.add(route, response);
  // Keep the first response for every pair: later replays must not hide an uncertain first write.
  if (!attempts.has(target.student._id.toString())) attempts.set(target.student._id.toString(), {
    student: target.student, lecture: target.lecture, dispatched: true, status: response.status,
    timeout: response.timeout, responseId: response.body?.data?.attendance?._id });
  const first = attempts.get(target.student._id.toString());
  if (first.status === 200 && response.status === 200 && first.responseId !== response.body?.data?.attendance?._id) first.responseId = 'IDENTITY_MISMATCH';
  return response;
}
async function sustained(options) {
  const profile = sustainedProfile(options.profile), fixture = await setup({ ...profile, volume: options.volume });
  const targets = targetsFor(fixture), attempts = new Map(), activeByPhase = {}, phaseReports = [];
  stage = 'ramp';
  const rampStarted = performance.now();
  const ramp = await openArrivals({ count: profile.users * 2, durationMs: profile.rampMs, maxInflight: 32, signal: abort.signal,
    dispatch: async n => { const active = Math.min(profile.users, 1 + Math.floor((performance.now() - rampStarted) / profile.rampMs * profile.users));
      ledger.add('ramp/profile', await runtime.http('/api/auth/profile', { session: targets[n % active].session })); } });
  partialMeasurement.ramp = ramp;
  check(!abort.signal.aborted, resourceGuard || 'CANCELLED');
  await startQr(fixture.groups);
  stage = 'sustained_hold';
  let studentOffset = 0, failureState = 'before-loss';
  const holdStarted = performance.now(), failureEvents = [];
  Object.assign(partialMeasurement, { phaseReports, activeByPhase, failureEvents });
  const failure = (async () => {
    while (performance.now() - holdStarted < profile.lossAfterMs && !abort.signal.aborted) await sleep(100);
    if (abort.signal.aborted) return;
    failureState = 'loss-window'; const begin = performance.now();
    await runtime.stop(0, 'SIGKILL');
    failureEvents.push({ event: 'owned-api-sigkill', elapsedMs: performance.now() - holdStarted, durationMs: performance.now() - begin });
    while (performance.now() - holdStarted < profile.recoverAfterMs && !abort.signal.aborted) await sleep(100);
    if (abort.signal.aborted) return;
    const recoveryStarted = performance.now(); await runtime.start(0);
    const probe = await runtime.http('/api/auth/profile', { session: targets[0].session, replica: 0 });
    failureEvents.push({ event: 'owned-api-restarted', elapsedMs: performance.now() - holdStarted,
      durationMs: performance.now() - recoveryStarted, authenticatedReadStatus: probe.status });
    check(probe.status === 200, 'RECOVERED_API_AUTH'); failureState = 'after-recovery';
  })().catch(error => { abort.abort(); throw error; });
  // Observe failure immediately; still await/drain every admitted request before propagating it.
  let failureError; const observedFailure = failure.catch(error => { failureError = error; });
  const backendHealthy = () => failureState === 'after-recovery' && runtime.current.length === 2 &&
    runtime.current.every(entry => entry.child.exitCode === null && entry.child.signalCode === null);
  for (const phase of profile.phases) {
    const healthyBackendAtStart = backendHealthy();
    const minuteIdentities = new Map(), successfulMinuteIdentities = new Map(), seen = new Set(), phaseStarted = performance.now(), phaseLedger = new RouteLedger(), windowLedger = new Map();
    const dispatch = async event => {
      const window = failureState, route = event.journey;
      if (event.role === 'student') {
        seen.add(event.identity); const minute = Math.floor((performance.now() - phaseStarted) / 60000);
        if (!minuteIdentities.has(minute)) minuteIdentities.set(minute, new Set());
        minuteIdentities.get(minute).add(event.identity);
      }
      let response;
      if (event.role === 'teacher') {
        const group = fixture.groups[event.identity];
        response = await runtime.http('/api/qr/status/' + group.display.sessionId, { session: group.teacherSession });
        if (response.status === 200 && response.body.data.isActive) group.display = { ...response.body.data, capturedAt: Date.now() };
        ledger.add('display', response);
      } else {
        const target = targets[event.identity];
        if (route === 'scan') response = await mark(target, attempts);
        else { const path = { profile: '/api/auth/profile', attendance: '/api/attendance/student', lectures: '/api/lectures/student' }[route];
          response = await runtime.http(path, { session: target.session }); ledger.add(route, response); }
      }
      if (event.role === 'student' && response.status === 200 && response.body?.success) {
        const minute = Math.floor((performance.now() - phaseStarted) / 60000);
        if (!successfulMinuteIdentities.has(minute)) successfulMinuteIdentities.set(minute, new Set());
        successfulMinuteIdentities.get(minute).add(event.identity);
      }
      phaseLedger.add(route, response);
      if (!windowLedger.has(window)) windowLedger.set(window, new RouteLedger());
      windowLedger.get(window).add(route, response);
    };
    const schedules = await runPhase({ ...phase, users: profile.users, teachers: fixture.groups.length, dispatch, signal: abort.signal, offset: studentOffset });
    const offeredRoutes = plannedRoutes(schedules.student.offered, profile.users, studentOffset, schedules.teacher.offered);
    const routeReport = phaseLedger.report(), phaseElapsedMs = performance.now() - phaseStarted;
    for (const [route, offered] of Object.entries(offeredRoutes)) {
      const row = routeReport[route] || { samples: 0, completed: 0, acceptedNew: 0, replay: 0 };
      routeReport[route] = { ...row, offered, dropped: offered - row.samples, offeredRps: offered / (phase.durationMs / 1000),
        achievedRps: row.completed / (phaseElapsedMs / 1000), failureFractionOfOffered: offered ? (offered - row.acceptedNew - row.replay) / offered : null };
    }
    studentOffset += schedules.student.offered; activeByPhase[phase.name] = seen.size;
    phaseReports.push({ ...phase, healthyBackendAtStart, healthyBackendAtEnd: backendHealthy(), schedules, successfulStudentIdentitiesPerMinute: Object.fromEntries([...successfulMinuteIdentities].map(([minute, ids]) => [minute, ids.size])), activeStudentIdentitiesPerMinute: Object.fromEntries([...minuteIdentities].map(([minute, ids]) => [minute, ids.size])), distinctStudentIdentitiesDispatched: seen.size, routes: routeReport, elapsedMs: phaseElapsedMs,
      failureWindows: Object.fromEntries([...windowLedger].map(([name, rows]) => [name, rows.report()])) });
    if (abort.signal.aborted) break;
  }
  await observedFailure; if (failureError) throw failureError;
  stage = 'durable_reconciliation'; const reconciliation = await reconcile(owned, [...attempts.values()]);
  return { config: profile, volume: options.volume || 'small', fixtureCountsBeforeLoad: fixture.counts,
    ...fixtureMetadata(fixture),
    ramp, phaseReports, activeByPhase, actualHoldElapsedMs: performance.now() - holdStarted,
    failureEvents, failureRouting: 'fixed round robin includes dead replica; no gateway failover simulation or mutation retry',
    scanValidity, reconciliation, initialScanResponsesRetained: attempts.size,
    limitations: ['scan journey after first acceptance is replay traffic; this does not measure sustained new attendance writes',
      'teacher status after the unchanged 60s session expires reports inactive; sessions are never extended'] };
}
async function waitUntil(timestamp) {
  while (Date.now() < timestamp && !abort.signal.aborted) await sleep(Math.min(100, timestamp - Date.now()));
  check(!abort.signal.aborted, resourceGuard || 'CANCELLED');
}
async function closeOwned() {
  clearInterval(monitor); monitor = undefined;
  while (monitoring) await sleep(10);
  try { if (runtime) { await runtime.close(); completedApiReports.push(...runtime.report()); } }
  finally {
    try { await mongoose.disconnect(); }
    finally {
      try { if (owned) await owned.close(); }
      finally { owned = undefined; runtime = undefined; }
    }
  }
}
async function matrix() {
  const cases = [];
  for (const students of [50, 100, 200]) {
    const fixture = await setup({ classes: 1, students }), targets = targetsFor(fixture), attempts = new Map();
    await startQr(fixture.groups);
    const group = fixture.groups[0], normal = Math.floor(students / 2), boundary = Math.floor(students / 4);
    const schedules = {};
    stage = 'matrix_normal';
    schedules.normal = await openArrivals({ count: normal, durationMs: 2000, maxInflight: 32, signal: abort.signal,
      dispatch: n => mark(targets[n], attempts, group.display, `${students}/normal`) });
    stage = 'matrix_near_boundary';
    await waitUntil((Math.floor(Date.now() / 6000) + 1) * 6000 - 150);
    const display = await runtime.http('/api/qr/status/' + group.display.sessionId, { session: group.teacherSession });
    check(display.status === 200 && display.body.data.isActive, 'BOUNDARY_DISPLAY');
    const captured = { ...display.body.data, capturedAt: Date.now() }, payload = JSON.parse(captured.qrData);
    const boundaryOffsetMs = captured.capturedAt - payload.slot * 6000;
    schedules.nearBoundary = await openArrivals({ count: boundary, durationMs: 500, maxInflight: 32, signal: abort.signal,
      dispatch: n => mark(targets[normal + n], attempts, captured, `${students}/near-boundary`) });
    stage = 'matrix_slow_mobile';
    await waitUntil(captured.capturedAt + 12500);
    schedules.slowMobile = await openArrivals({ count: students - normal - boundary, durationMs: 1000, maxInflight: 32, signal: abort.signal,
      dispatch: n => mark(targets[normal + boundary + n], attempts, captured, `${students}/slow-mobile`) });
    const reconciliation = await reconcile(owned, [...attempts.values()]);
    cases.push({ students, classes: 1, actualFrozenRosterSize: await owned.db.collection('lectures').findOne({ _id: group.lecture._id }).then(row => row.roster.length),
      captureOffsetWithinSlotMs: boundaryOffsetMs, captureWasWithinLast500msOfSlot: boundaryOffsetMs >= 5500,
      slowMobileMinimumCaptureDelayMs: 12500, schedules, reconciliation });
    await sampleResources(); await closeOwned();
    if (abort.signal.aborted) break;
  }
  return { cases, scanValidity, policy: { sessionMs: 60000, slotMs: 6000, previousSlotAccepted: true, mutationRetries: 0 },
    limitations: ['direct local network with delayed captured payload; no mobile radio or browser simulation',
      'capture offset is observed after rendering/network; a missed boundary is reported, never presented as boundary coverage'] };
}
async function loginPressure() {
  const fixture = await setup({ classes: 1, students: 10 }), group = fixture.groups[0];
  stage = 'separate_login_pressure';
  const schedule = await openArrivals({ count: 60, durationMs: 30000, maxInflight: 8, signal: abort.signal, dispatch: async n => {
    const bootstrap = await runtime.http('/api/auth/csrf'); ledger.add('login/bootstrap', bootstrap);
    if (bootstrap.status !== 200 || !bootstrap.cookie) return;
    const response = await runtime.http('/api/auth/login', { method: 'POST',
      session: { Cookie: bootstrap.cookie, 'X-CSRF-Token': bootstrap.body.data.csrfToken },
      body: { email: group.students[n % group.students.length].email, password: fixture.password } });
    ledger.add('login/password', response);
    if (response.status === 200 && response.cookie) ledger.add('login/logout', await runtime.http('/api/auth/logout', { method: 'POST',
      session: { Cookie: response.cookie, 'X-CSRF-Token': response.body.data.csrfToken } }));
  } });
  return { schedule, offeredLoginJourneys: 60, offeredJourneyRps: 2, syntheticAccounts: 10,
    description: 'separate real CSRF/bootstrap + bcrypt login + successful-login logout; unchanged account/IP admission; no retry',
    limitations: ['one loopback source IP deliberately shares login admission; rejected attempts remain failures',
      'journey throughput is distinct from individual HTTP request RPS'] };
}

try {
  options = parseSustainedOptions(process.argv.slice(2)); output = options.output;
  stage = 'output_preflight';
  try { await preflightOutput(output); } catch (error) { output = undefined; throw error; }
  deadline = setTimeout(() => { resourceGuard = 'HARNESS_WALL_CLOCK_BUDGET'; abort.abort(); }, 75 * 60000);
  const measurement = options.profile === 'matrix' ? await matrix() : options.profile === 'login-pressure' ? await loginPressure() : await sustained(options);
  await sampleResources();
  const routes = ledger.report();
  const noDurableLoss = row => row.acceptedMissing === 0 && row.responseIdentityMismatches === 0 && row.duplicateGroups === 0;
  const reconciliation = measurement.reconciliation || measurement.cases?.map(row => row.reconciliation);
  const gates = {
    noLostOrDuplicateAcceptedRecords: Array.isArray(reconciliation) ? reconciliation.every(noDurableLoss) : reconciliation ? noDurableLoss(reconciliation) : null,
    noUncertainCommittedInitialWrites: Array.isArray(reconciliation) ? reconciliation.every(row => row.failedOrUncertainCommitted === 0) : reconciliation ? reconciliation.failedOrUncertainCommitted === 0 : null,
    acceptedScanP95: routes.scan ? routes.scan.newAcceptedLatencyMs.p95 !== null && routes.scan.newAcceptedLatencyMs.p95 <= 750 : null,
    cleanFifteenMinute200RpsValidation: measurement.phaseReports ? cleanValidationGate(measurement.phaseReports) : null,
    allHoldMinutesVisitedEveryStudent: measurement.phaseReports ? activityGate(measurement.config, measurement.phaseReports) : null,
    offeredFailureBelowPointOnePercentByPhase: measurement.phaseReports ? Object.fromEntries(measurement.phaseReports.map(phase => [phase.name, Object.values(phase.routes).every(route => route.failureFractionOfOffered !== null && route.failureFractionOfOffered < 0.001)])) : null,
    readP95ByRoute: Object.fromEntries(['profile', 'attendance', 'lectures', 'display'].filter(route => routes[route]).map(route => [route,
      routes[route].acceptedLatencyMs.p95 !== null && routes[route].acceptedLatencyMs.p95 <= 500])),
  };
  result = { schemaVersion: 1, classification: 'isolated-local-diagnostic-not-release-capacity', profile: options.profile,
    startedAt, versions: { node: process.version, mongoose: mongoose.version, mongodb: mongoVersion },
    machine: { platform: os.platform(), architecture: os.arch(), logicalCpus: os.cpus().length, cpuModel: os.cpus()[0]?.model,
      totalMemoryBytes: os.totalmem(), freeMemoryBytesAtReport: os.freemem(), loadAverage: os.loadavg() },
    parentResources: { maxRssBytes: process.resourceUsage().maxRSS * 1024, cpuMicros: process.cpuUsage() },
    elapsedMs: performance.now() - started, cancelled: abort.signal.aborted, resourceGuard,
    measurement, fixtureSetups, routes, gates, apiProcesses: runtime?.report() || [], processResources: [...resourceRows.values()].map(row => ({ ...row,
      observedCpuUserTicksDelta: row.first.available && row.lastAvailable ? row.lastAvailable.cpuUserTicks - row.first.cpuUserTicks : null,
      observedCpuSystemTicksDelta: row.first.available && row.lastAvailable ? row.lastAvailable.cpuSystemTicks - row.first.cpuSystemTicks : null,
      observedPhysicalReadBytesDelta: Number.isFinite(row.first.readBytes) && Number.isFinite(row.lastAvailable?.readBytes) ? row.lastAvailable?.readBytes - row.first.readBytes : null,
      observedPhysicalWriteBytesDelta: Number.isFinite(row.first.writeBytes) && Number.isFinite(row.lastAvailable?.writeBytes) ? row.lastAvailable?.writeBytes - row.first.writeBytes : null })),
    resourceBudgets: { parentHeapMiB: 384, apiHeapMiB: 256, mongoCacheGiB: 0.25, summedOwnedRssLimitBytes: 2 * 1024 ** 3,
      minimumRemainingDiskBytes: 1024 ** 3, monitorIntervalMs: 30000, wallClockLimitMs: 75 * 60000 },
    accounting: { latencyHistogramResolutionMs: 1, latencyOverflowBucketMs: 10001, retries: 0,
      activeIdentitiesAreNotInflightRequests: true, maxStudentInflight: 64, maxTeacherInflight: 8,
      poolCheckoutMetric: 'event-provided checkout-start to outcome durationMS; excludes checked-out use; cumulative measured count/sum/max',
      limiterMetric: 'RequestCounter Mongoose query wall time; subset of limiter overhead, includes Mongo round trip and pool time',
      procCpuMetric: 'cumulative Linux clock ticks per owned PID; no assumed CLK_TCK or host attribution',
      procIoMetric: 'per-owned-PID read_bytes/write_bytes; page cache and process lifetime affect physical IO attribution' },
    unavailableMetrics: ['total limiter middleware overhead exclusive of driver/pool/query time', 'provider ingress or managed Mongo failover',
      'provider storage IO or volume billing', 'mobile network latency/radio/browser behavior', 'provider backup/PITR'], releaseCapacityProven: false };
  if (abort.signal.aborted) process.exitCode = 1;
} catch (error) {
  result = { ...failureReport({ profile: options?.profile, stage, elapsedMs: performance.now() - started, resourceGuard,
    fixtures: fixtureSetups, progress: seedProgress, routes: ledger.report(), error }), startedAt,
    cancelled: abort.signal.aborted, partialMeasurement, processResources: [...resourceRows.values()],
    scanValidity, apiProcesses: runtime?.report() || [] };
  process.exitCode = 1;
} finally {
  clearTimeout(deadline); clearInterval(monitor);
  try { await closeOwned(); } catch { result.cleanupFailed = true; process.exitCode = 1; }
}
if (completedApiReports.length) result.apiProcesses = completedApiReports;
const json = JSON.stringify(result, null, 2) + '\n';
if (output) {
  try { await mkdir(dirname(output), { recursive: true }); await writeFile(output, json, { flag: 'wx', mode: 0o600 }); }
  catch { process.exitCode = 1; process.stdout.write(JSON.stringify({ failed: true, stage: 'output', code: 'OUTPUT_NOT_CREATED', releaseCapacityProven: false }) + '\n'); }
} else process.stdout.write(json);
