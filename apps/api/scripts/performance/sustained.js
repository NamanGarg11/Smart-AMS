import { performance } from 'node:perf_hooks';
import { setTimeout } from 'node:timers/promises';
import { parseOptions } from './config.js';
import { openArrivals } from './load.js';

export function parseSustainedOptions(args) {
  const seen = new Set(), options = {};
  for (const arg of args) {
    const match = /^--(profile|volume|output)=(.+)$/.exec(arg);
    if (!match || seen.has(match[1])) throw new Error('Invalid sustained option');
    seen.add(match[1]);
    if (match[1] === 'output') options.output = parseOptions([arg]).output;
    else options[match[1]] = match[2];
  }
  if (!['sustained', 'smoke', 'matrix', 'login-pressure'].includes(options.profile)) throw new Error('Explicit fixed profile required');
  if (options.volume && (options.volume !== 'baseline' || options.profile !== 'sustained')) throw new Error('Baseline requires sustained profile');
  return options;
}
export function sustainedProfile(name) {
  if (name === 'sustained') return { users: 1000, classes: 20, students: 50, rampMs: 120000,
    phases: [{ name: 'initial-controlled-failure', classification: 'controlled-failure', durationMs: 60000, studentRps: 196, teacherRps: 4, thinkTimeMs: 1000000 / 196 },
      { name: 'clean-200rps-validation', classification: 'clean-validation', durationMs: 900000, studentRps: 196, teacherRps: 4, thinkTimeMs: 1000000 / 196 },
      { name: 'remaining-hold', classification: 'remaining-hold', durationMs: 2640000, studentRps: 48, teacherRps: 2, thinkTimeMs: 1000000 / 48 }],
    lossAfterMs: 17000, recoverAfterMs: 32000 };
  if (name === 'smoke') return { users: 4, classes: 2, students: 2, rampMs: 1000,
    phases: [{ name: 'smoke-only', classification: 'smoke-only', durationMs: 8000, studentRps: 4, teacherRps: 1, thinkTimeMs: 1000 }],
    lossAfterMs: 4500, recoverAfterMs: 6000 };
  throw new Error('Unknown sustained profile');
}
export const studentJourney = cycle => ['profile', 'attendance', 'lectures', 'scan'][cycle % 4];
// Each student advances one step per visit, starting at a stable identity offset.
export const journeyFor = (sequence, users) => studentJourney(Math.floor(sequence / users) + sequence % users % 4);
export async function runRamp({ users, rampMs, dispatch, signal, now, sleep }) {
  if (!Number.isSafeInteger(users) || users < 1 || users > 1000) throw new Error('Invalid ramp identity count');
  const clock = now || (() => performance.now()), wait = sleep || (ms => setTimeout(ms)), started = clock();
  const counts = new Uint8Array(users);
  const schedule = await openArrivals({ count: users * 2, durationMs: rampMs, maxInflight: 32, now, sleep, signal,
    dispatch: index => { const identity = Math.floor(index / 2); counts[identity]++; return dispatch(identity); } });
  while (!signal?.aborted && clock() < started + rampMs) await wait(Math.ceil(started + rampMs - clock()));
  return { ...schedule, elapsedMs: clock() - started, identities: { offered: users,
    minOfferedPerIdentity: 2, maxOfferedPerIdentity: 2, dispatched: counts.filter(count => count > 0).length,
    minDispatchedPerIdentity: Math.min(...counts), maxDispatchedPerIdentity: Math.max(...counts) } };
}
export function plannedRoutes(studentCount, users, offset, teacherCount) {
  const routes = { profile: 0, attendance: 0, lectures: 0, scan: 0, display: teacherCount };
  for (let n = 0; n < studentCount; n++) routes[journeyFor(n + offset, users)]++;
  return routes;
}
export function activityGate(config, phases) {
  return phases.length === config.phases.length && phases.every((phase, index) =>
    phase.elapsedMs >= config.phases[index].durationMs &&
    Array.from({ length: Math.ceil(config.phases[index].durationMs / 60000) }, (_, minute) =>
      phase.activeStudentIdentitiesPerMinute[minute] === config.users).every(Boolean));
}
export function cleanValidationGate(phases) {
  const clean = phases.filter(phase => phase.classification === 'clean-validation');
  if (clean.length !== 1) return false;
  const phase = clean[0];
  if (phase.durationMs !== 900000 || phase.elapsedMs < 900000 || phase.studentRps !== 196 || phase.teacherRps !== 4 ||
      !phase.healthyBackendAtStart || !phase.healthyBackendAtEnd) return false;
  for (const [role, expected] of [['student', 176400], ['teacher', 3600]]) {
    const schedule = phase.schedules?.[role];
    if (schedule?.offered !== expected || schedule.dispatched !== expected) return false;
  }
  const routes = ['profile', 'attendance', 'lectures', 'scan', 'display'];
  if (routes.reduce((sum, route) => sum + (phase.routes?.[route]?.offered || 0), 0) !== 180000) return false;
  return routes.every(route => {
    const row = phase.routes?.[route], p95 = row?.acceptedLatencyMs?.p95;
    return row?.offered > 0 && row.samples === row.offered && row.failureFractionOfOffered < 0.001 &&
      Number.isFinite(p95) && p95 <= (route === 'scan' ? 750 : 500);
  });
}
export const validCapture = (scan, now, end) => now < end && [Math.floor(now / 6000), Math.floor(now / 6000) - 1].includes(scan.slot);
export async function runPhase({ durationMs, studentRps, teacherRps, users, teachers, dispatch, signal, now, sleep, offset = 0 }) {
  if (!Number.isSafeInteger(users) || users < 1 || !Number.isSafeInteger(teachers) || teachers < 1) throw new Error('Invalid role counts');
  const clock = now || (() => performance.now()), wait = sleep || (ms => setTimeout(ms)), started = clock();
  const schedule = (role, rps, maxInflight) => openArrivals({ count: durationMs * rps / 1000, durationMs,
    maxInflight, now, sleep, signal, dispatch: index => {
      const sequence = index + (role === 'student' ? offset : 0), count = role === 'student' ? users : teachers;
      return dispatch({ role, identity: sequence % count, journey: role === 'student' ? journeyFor(sequence, count) : 'display', sequence });
    } });
  const [student, teacher] = await Promise.all([schedule('student', studentRps, 64), schedule('teacher', teacherRps, 8)]);
  while (!signal?.aborted && clock() < started + durationMs) await wait(Math.ceil(started + durationMs - clock()));
  return { student, teacher };
}

// Fixed 1ms buckets through the HTTP deadline keep memory independent of run duration.
const histogram = () => new Uint32Array(10002);
function quantiles(bins) {
  const count = bins.reduce((sum, n) => sum + n, 0), result = {};
  for (const p of [50, 95, 99]) {
    let total = 0; result['p' + p] = null;
    for (let n = 0; count && n < bins.length; n++) { total += bins[n]; if (total >= Math.ceil(count * p / 100)) { result['p' + p] = n; break; } }
  }
  return result;
}
export class RouteLedger {
  #routes = new Map();
  add(route, sample) {
    if (!this.#routes.has(route)) this.#routes.set(route, { samples: 0, completed: 0, acceptedNew: 0, replay: 0,
      rejectedExpired: 0, rejectedOther: 0, rateLimited429: 0, unavailable503: 0, requestTimeout504: 0, timeouts: 0, transportErrors: 0,
      latency: histogram(), accepted: histogram(), newAccepted: histogram(), statuses: {} });
    const row = this.#routes.get(route), good = sample.status === 200 && sample.body?.success;
    row.samples++; row.completed += Number(Number.isInteger(sample.status));
    row.statuses[String(sample.status || 'transport')] = (row.statuses[String(sample.status || 'transport')] || 0) + 1;
    const bucket = Math.min(10001, Math.max(0, Math.ceil(sample.ms || 0))); row.latency[bucket]++;
    if (good) { row[sample.body.alreadyMarked ? 'replay' : 'acceptedNew']++; row.accepted[bucket]++; if (!sample.body.alreadyMarked) row.newAccepted[bucket]++; }
    else if (sample.status === 429) row.rateLimited429++;
    else if (sample.status === 503) row.unavailable503++;
    else if (sample.status === 504 && sample.body?.code === 'REQUEST_TIMEOUT') row.requestTimeout504++;
    else if (sample.expired) row.rejectedExpired++;
    else if (!sample.transportError) row.rejectedOther++;
    row.timeouts += Number(Boolean(sample.timeout || sample.status === 504 && sample.body?.code === 'REQUEST_TIMEOUT')); row.transportErrors += Number(Boolean(sample.transportError));
  }
  report() { return Object.fromEntries([...this.#routes].map(([name, row]) => {
    const { latency, accepted, newAccepted, ...counts } = row;
    return [name, { ...counts, latencyMs: quantiles(latency), acceptedLatencyMs: quantiles(accepted), newAcceptedLatencyMs: quantiles(newAccepted) }];
  })); }
}
