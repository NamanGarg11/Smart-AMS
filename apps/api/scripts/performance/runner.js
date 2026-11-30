import './isolate.js';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import os from 'node:os';
import mongoose from 'mongoose';
import connectDB from '../../src/config/database.js';
import { issueSession } from '../../src/utils/browserSessions.js';
import { createOwnedDatabase, seedFixtures, reconcile } from './fixtures.js';
import { childEnvironment, parseOptions, repository } from './config.js';
import { openArrivals, summarize, readLatencyGates } from './load.js';
import { diagnoseStudentQueries } from './student-queries.js';

// Never load dotenv here. Every connection and request target is owned by this run.
const abort = new AbortController(), children = [], coverage = [0, 0];
process.once('SIGINT', () => abort.abort());
process.once('SIGTERM', () => abort.abort());
let stage = 'options', owned, output, result, cursor = 0;
const check = (condition, code) => { if (!condition) throw Object.assign(new Error(code), { code }); };
const pathFor = name => resolve(repository, 'apps/api', name);

async function startChild(env) {
  const child = fork(pathFor('src/server.js'), [], { cwd: owned.directory, env,
    execArgv: ['--max-old-space-size=256', '--require', pathFor('scripts/performance/probe.cjs')],
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  const entry = { child, samples: [], discardedLogBytes: 0 };
  children.push(entry);
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { entry.discardedLogBytes += data.length; });
  child.on('message', message => { if (message.kind === 'resources') entry.samples.push(message); });
  await new Promise((resolveReady, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error('startup'), { code: 'CHILD_START_TIMEOUT' })), 20000);
    child.on('message', message => {
      if (message.kind === 'ready') { entry.port = message.port; clearTimeout(timer); resolveReady(); }
    });
    child.once('error', () => { clearTimeout(timer); reject(new Error('Child start failed')); });
    child.once('exit', () => { clearTimeout(timer); reject(new Error('Child exited before startup')); });
  });
  return entry;
}
async function stopChild(entry) {
  if (entry.child.exitCode !== null || entry.child.signalCode !== null) return;
  const exited = once(entry.child, 'exit');
  entry.child.kill('SIGTERM');
  const timer = setTimeout(() => entry.child.kill('SIGKILL'), 31000);
  try { await exited; } finally { clearTimeout(timer); }
}
async function http(path, { session, method = 'GET', body, replica, headers = {} } = {}) {
  const index = replica ?? cursor++ % 2, begin = performance.now();
  coverage[index]++;
  try {
    const response = await fetch(`http://127.0.0.1:${children[index].port}${path}`, {
      method, signal: AbortSignal.timeout(10000), headers: {
        'Content-Type': 'application/json', Origin: origin, ...session, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const payload = await response.json();
    return { status: response.status, body: payload, ms: performance.now() - begin,
      cookie: response.headers.getSetCookie().find(v => v.startsWith('attendance_session='))?.split(';')[0], replica: index };
  } catch (error) { return { timeout: error.name === 'TimeoutError', transportError: true, ms: performance.now() - begin, replica: index }; }
}
const origin = 'http://127.0.0.1:' + (10000 + randomBytes(2).readUInt16BE() % 50000);
const sessionHeaders = issued => ({ Cookie: 'attendance_session=' + issued.token, 'X-CSRF-Token': issued.csrfToken });
const schedules = new Map(), samples = new Map();
function record(route, sample) { if (!samples.has(route)) samples.set(route, []); samples.get(route).push(sample); }

try {
  const startedAt = new Date().toISOString();
  const options = parseOptions(process.argv.slice(2));
  output = options.output;
  stage = 'owned_database';
  owned = await createOwnedDatabase(options);
  stage = 'synthetic_seed';
  const fixture = await seedFixtures(owned, { ...options, signal: abort.signal });
  check(!abort.signal.aborted, 'SEED_CANCELLED');
  await connectDB(owned.uri);
  stage = 'two_api_startup';
  const env = childEnvironment({ uri: owned.uri, directory: owned.directory, origin, key: randomBytes(32).toString('hex') });
  await startChild(env); await startChild(env);
  for (let replica = 0; replica < 2; replica++) check((await http('/health/ready', { replica })).status === 200, 'NOT_READY');
  stage = 'session_setup';
  for (const group of fixture.groups) {
    group.teacherSession = sessionHeaders(await issueSession(group.teacher));
    group.studentSessions = [];
    for (const student of group.students) group.studentSessions.push(sessionHeaders(await issueSession(student)));
  }
  // Real browser bootstrap, CSRF rejection, bcrypt login, cross-process session and revocation.
  const bootstrap = await http('/api/auth/csrf', { replica: 0 });
  check(bootstrap.status === 200 && bootstrap.cookie, 'CSRF_BOOTSTRAP');
  const loginFields = { email: fixture.groups[0].teacher.email, password: fixture.password };
  check((await http('/api/auth/login', { method: 'POST', body: loginFields,
    session: { Cookie: bootstrap.cookie }, replica: 1 })).status === 403, 'CSRF_DENIAL');
  const login = await http('/api/auth/login', { method: 'POST', body: loginFields, replica: 1,
    session: { Cookie: bootstrap.cookie, 'X-CSRF-Token': bootstrap.body.data.csrfToken } });
  check(login.status === 200 && login.cookie, 'LOGIN_SMOKE');
  const loggedIn = { Cookie: login.cookie, 'X-CSRF-Token': login.body.data.csrfToken };
  for (let replica = 0; replica < 2; replica++) check((await http('/api/auth/profile', { session: loggedIn, replica })).status === 200, 'CROSS_REPLICA_AUTH');
  check((await http('/api/auth/logout', { method: 'POST', session: loggedIn, replica: 0 })).status === 200, 'LOGOUT_SMOKE');
  check((await http('/api/auth/profile', { session: loggedIn, replica: 1 })).status === 401, 'CROSS_REPLICA_REVOCATION');
  let studentQueryDiagnostics;
  if (options.diagnostics === 'student-lectures') {
    stage = 'student_query_diagnostics';
    process.stderr.write(JSON.stringify({ stage }) + '\n');
    const group = fixture.groups[0];
    studentQueryDiagnostics = await diagnoseStudentQueries({ db: owned.db, student: group.students[0],
      session: group.studentSessions[0], http, signal: abort.signal,
      date: new Date(group.lecture.date.getTime() + 19800000).toISOString().slice(0, 10) });
  }
  stage = 'start_qr';
  for (const group of fixture.groups) {
    const started = await http(`/api/lectures/${group.lecture._id}/start-qr`, { method: 'POST', session: group.teacherSession });
    check(started.status === 200, 'QR_START');
    group.display = { ...started.body.data, capturedAt: Date.now() };
  }
  const targets = fixture.groups.flatMap(group => group.students.map((student, n) => ({ student, lecture: group.lecture,
    group, session: group.studentSessions[n] })));
  const attempts = targets.map(target => ({ student: target.student, lecture: target.lecture }));
  stage = 'timed_load';
  // Separate open schedules run concurrently: 1000 distinct scans/10s (classroom),
  // 5 authenticated reads/s, teacher display fetch for each class every 6 seconds.
  const readPaths = ['/api/auth/profile', '/api/attendance/student', '/api/lectures/student'];
  const scanRun = openArrivals({ count: targets.length, durationMs: options.durationMs, maxInflight: 32, signal: abort.signal,
    dispatch: async n => {
      const target = targets[n], display = target.group.display, scan = JSON.parse(display.qrData);
      const validAt = now => now < new Date(display.endTime).getTime() && [Math.floor(now / 6000), Math.floor(now / 6000) - 1].includes(scan.slot);
      const validAtCapture = validAt(display.capturedAt), validAtDispatch = validAt(Date.now());
      attempts[n].dispatched = true;
      const response = await http('/api/attendance/mark', { method: 'POST', session: target.session, body: { qrData: display.qrData } });
      const sample = { ...response, expired: response.status === 400 && /expir/i.test(response.body?.message || ''),
        validAtCapture, validAtDispatch, validAtCompletion: validAt(Date.now()) };
      record('scan', sample);
      Object.assign(attempts[n], { status: response.status, timeout: response.timeout,
        replica: response.replica, responseId: response.body?.data?.attendance?._id });
    } });
  const readRun = openArrivals({ count: 50, durationMs: options.durationMs, maxInflight: 8, signal: abort.signal,
    dispatch: async n => {
      const target = targets[n % targets.length], path = readPaths[n % readPaths.length];
      record(path, await http(path, { session: target.session }));
    } });
  const displayRun = openArrivals({ count: options.classes * 2, durationMs: 12000, maxInflight: 4, signal: abort.signal,
    dispatch: async n => {
      const group = fixture.groups[n % fixture.groups.length];
      const response = await http('/api/qr/status/' + group.display.sessionId, { session: group.teacherSession });
      record('teacherDisplay', response);
      if (response.status === 200 && response.body.data.isActive) group.display = { ...response.body.data, capturedAt: Date.now() };
    } });
  const [scanSchedule, readSchedule, displaySchedule] = await Promise.all([scanRun, readRun, displayRun]);
  schedules.set('scan', scanSchedule); schedules.set('teacherDisplay', displaySchedule);
  for (const path of readPaths) {
    const routeIndex = readPaths.indexOf(path);
    const offered = Math.floor((49 - routeIndex) / 3) + 1;
    // Read schedule drops are shared; per-route dispatched/completed remain exact.
    schedules.set(path, { offered, dispatched: samples.get(path)?.length || 0, durationMs: options.durationMs,
      elapsedMs: readSchedule.elapsedMs, dropped: offered - (samples.get(path)?.length || 0) });
  }
  stage = 'durable_reconciliation';
  const reconciliation = await reconcile(owned, attempts);
  stage = 'replay_stop_smoke';
  const own = targets.find((t, n) => attempts[n].status === 200);
  check(own, 'NO_ACCEPTED_SCAN');
  const acceptedAttempt = attempts[targets.indexOf(own)];
  const first = acceptedAttempt.responseId;
  for (let replica = 0; replica < 2; replica++) check((await http('/api/auth/profile', { session: own.session, replica })).status === 200, 'STUDENT_CROSS_REPLICA_AUTH');
  const mark = replica => http('/api/attendance/mark', { replica, method: 'POST', session: own.session,
    body: { qrData: own.group.display.qrData } });
  const replay = await mark(1 - acceptedAttempt.replica);
  check(replay.status === 200 && replay.body.alreadyMarked && replay.body.data.attendance._id === first, 'REPLAY_IDENTITY');
  check((await http('/api/qr/stop/' + own.group.display.sessionId, { replica: 0, method: 'POST',
    session: own.group.teacherSession })).status === 200, 'STOP_SMOKE');
  const stoppedReplay = await mark(1);
  check(stoppedReplay.status === 200 && stoppedReplay.body.alreadyMarked && stoppedReplay.body.data.attendance._id === first, 'STOP_REPLAY_IDENTITY');
  stage = 'query_resources';
  const queryPlans = [];
  for (const [collection, filter, sort] of [
    ['attendances', { studentId: own.student._id, lectureId: own.lecture._id }, {}],
    ['lectures', { 'roster.studentId': own.student._id, status: 'completed' }, { date: -1, _id: -1 }],
    ['lectures', { teacherId: own.group.teacher._id, status: 'completed' }, { date: -1, _id: -1 }],
  ]) {
    const plan = await owned.db.collection(collection).find(filter).sort(sort).limit(20).explain('executionStats');
    const stats = plan.executionStats;
    const indexes = new Set();
    const visit = node => { if (!node || typeof node !== 'object') return; if (node.indexName) indexes.add(node.indexName); for (const value of Object.values(node)) visit(value); };
    visit(plan.queryPlanner.winningPlan);
    queryPlans.push({ collection, indexes: [...indexes], returned: stats.nReturned, keysExamined: stats.totalKeysExamined,
      docsExamined: stats.totalDocsExamined, executionTimeMs: stats.executionTimeMillis });
  }
  const serverStatus = await owned.db.admin().command({ serverStatus: 1 });
  const mongoVersion = (await owned.db.admin().command({ buildInfo: 1 })).version;
  stage = 'single_api_loss';
  const drainStart = performance.now();
  await stopChild(children[0]);
  const survivor = await http('/api/auth/profile', { session: own.session, replica: 1 });
  check(survivor.status === 200, 'SURVIVOR_AUTH_READ');
  const routes = Object.fromEntries([...schedules].map(([route, schedule]) => [route, summarize(samples.get(route) || [], schedule)]));
  const scans = samples.get('scan') || [], reads = readPaths.flatMap(path => samples.get(path) || []);
  const validity = { offered: scanSchedule.offered, dispatched: scans.length,
    acceptedInitiallyValid: scans.filter(s => s.status === 200 && s.validAtCapture && s.validAtDispatch).length,
    ...Object.fromEntries(['validAtCapture', 'validAtDispatch', 'validAtCompletion'].map(field =>
    [field, { valid: scans.filter(s => s[field]).length, invalid: scans.filter(s => !s[field]).length }])) };
  const combinedReadStats = summarize(reads, readSchedule);
  const readP95Gates = readLatencyGates(Object.fromEntries([...readPaths, 'teacherDisplay'].map(route => [route, routes[route]])));
  const failureFraction = (scanSchedule.offered - routes.scan.accepted) / scanSchedule.offered;
  const gates = { scansP95: routes.scan.acceptedLatencyMs.p95 !== null && routes.scan.acceptedLatencyMs.p95 <= 750,
    readsP95: readP95Gates.pass,
    offeredScanFailureBelowPointOnePercent: failureFraction < 0.001,
    offeredReadFailureBelowPointOnePercent: (readSchedule.offered - reads.filter(s => s.status === 200).length) / readSchedule.offered < 0.001,
    noLostOrDuplicateAcceptedRecords: reconciliation.acceptedMissing === 0 && reconciliation.responseIdentityMismatches === 0 && reconciliation.duplicateGroups === 0,
    noFailedOrUncertainCommitted: reconciliation.failedOrUncertainCommitted === 0 };
  const hostMemory = {};
  if (os.platform() === 'linux') {
    const meminfo = await readFile('/proc/meminfo', 'utf8');
    for (const [name, field] of [['MemAvailable', 'availableBytes'], ['SwapTotal', 'swapTotalBytes'], ['SwapFree', 'swapFreeBytes']]) {
      const match = meminfo.match(new RegExp('^' + name + ':\\s+(\\d+)', 'm'));
      hostMemory[field] = match ? Number(match[1]) * 1024 : null;
    }
  }
  const cgroupMemory = {};
  if (os.platform() === 'linux') {
    for (const name of ['current', 'peak', 'max']) {
      try { const value = (await readFile('/sys/fs/cgroup/memory.' + name, 'utf8')).trim();
        cgroupMemory[name + 'Bytes'] = value === 'max' ? 'unlimited' : Number(value);
      } catch { cgroupMemory[name + 'Bytes'] = null; }
    }
  }
  result = { schemaVersion: 1, classification: 'isolated-local-diagnostic-not-release-capacity', scenario: options.scenario,
    startedAt, timestamp: new Date().toISOString(), versions: { node: process.version, mongodb: mongoVersion, mongoose: mongoose.version },
    machine: { platform: os.platform(), architecture: os.arch(), logicalCpus: os.cpus().length, cpuModel: os.cpus()[0].model,
      totalMemoryBytes: os.totalmem(), freeMemoryBytesAtReport: os.freemem(), hostMemoryAtReport: hostMemory, loadAverage: os.loadavg() },
    config: { volume: options.volume || 'small', parentNodeHeapMiB: 384, apiProcesses: 2, apiNodeHeapMiB: 256, mongoMembers: 1, mongoCacheGiB: 0.25,
      classes: options.classes, studentsPerClass: options.students, durationMs: options.durationMs,
      scanInflightLimit: 32, readInflightLimit: 8, httpTimeoutMs: 10000, sessionDurationMs: 60000, qrSlotMs: 6000,
      previousSlotAccepted: true, historyDays: fixture.historyDays, readArrivalRps: 5, retries: 0 },
    fixtureCountsBeforeLoad: fixture.counts, fixtureDefinition: fixture.definition || null,
    fixtureSeedElapsedMs: fixture.seedElapsedMs, fixtureReferenceAudit: fixture.referenceAudit || null,
    fixtureHistoryDistribution: fixture.historyDistribution || null, fixtureStorageBeforeLoad: fixture.storageBeforeLoad || null,
    resources: { parentMaxRssBytes: process.resourceUsage().maxRSS * 1024, cgroupMemoryAtReport: cgroupMemory,
      freeDiskBytesBeforeSeed: owned.freeDiskBytesBeforeSeed, baselineMinimumFreeDiskBytes: options.volume ? 5 * 1024 ** 3 : null,
      baselineConservativeDiskEstimateBytes: options.volume ? 4 * 1024 ** 3 : null, cgroupScope: 'host-provided cgroup; shared and not provider-reserved capacity' }, indexes: owned.indexes, routes, readSchedule, combinedReadStats, readP95Gates: readP95Gates.byRoute, validity, reconciliation,
    smoke: { loginCsrf: true, crossReplicaSessionAndRevocation: true, replayIdentity: true, stoppedReplayIdentity: true,
      singleApiSigterm: { exited: children[0].child.exitCode === 0, drainMs: performance.now() - drainStart,
        survivingAuthenticatedRead: survivor.status === 200, readinessDuringDrain: 'not observed; listener closed' } },
    apiProcesses: children.map((entry, index) => ({ pid: entry.child.pid, requestsDispatched: coverage[index],
      resourceSampleCount: entry.samples.length, cpuMicros: entry.samples.at(-1)?.cpu || null,
      maxRssBytes: entry.samples.length ? Math.max(...entry.samples.map(s => s.rssBytes)) : null,
      maxIntervalEventLoopP95Ms: entry.samples.length ? Math.max(...entry.samples.map(s => s.eventLoopP95Ms)) : null,
      maxEventLoopDelayMs: entry.samples.length ? Math.max(...entry.samples.map(s => s.eventLoopMaxMs)) : null,
      discardedLogBytes: entry.discardedLogBytes })),
    mongo: { residentMiB: serverStatus.mem.resident, connectionsCurrent: serverStatus.connections.current,
      cacheBytes: serverStatus.wiredTiger.cache['bytes currently in the cache'],
      cacheMaxBytes: serverStatus.wiredTiger.cache['maximum bytes configured'] },
    queryPlans, ...(studentQueryDiagnostics ? { studentQueryDiagnostics } : {}),
    gates, localBudgetsPass: Object.values(gates).every(Boolean), releaseCapacityProven: false,
    unavailableMetrics: ['driver pool wait durations', 'Mongo process CPU', 'host disk IO attribution', 'managed replica-set failover', 'provider backup/restore'],
    remaining: [...(options.volume ? [] : ['10k users/100k lectures/1m attendance representative seed']), '1000 active users 60-minute hold',
      '15-minute 200 RPS mix', '50/100/200 student class matrix', 'slow mobile and near-slot-boundary runs',
      'managed topology failure/recovery and final deployment retest'] };
  if (abort.signal.aborted) { result.cancelled = true; process.exitCode = 1; }
} catch (error) {
  result = { schemaVersion: 1, classification: 'isolated-local-diagnostic-not-release-capacity', failed: true,
    stage, code: /^[A-Z_0-9]{1,50}$/.test(String(error.code)) ? error.code : 'HARNESS_FAILED',
    releaseCapacityProven: false };
  process.exitCode = 1;
} finally {
  try { await Promise.allSettled(children.map(stopChild)); }
  finally { try { await mongoose.disconnect(); } finally { if (owned) await owned.close(); } }
}
const json = JSON.stringify(result, null, 2) + '\n';
if (output) {
  try {
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, json, { mode: 0o600, flag: 'wx' });
  } catch {
    process.exitCode = 1;
    process.stdout.write(JSON.stringify({ failed: true, stage: 'output', code: 'OUTPUT_NOT_CREATED', releaseCapacityProven: false }) + '\n');
  }
} else process.stdout.write(json);
