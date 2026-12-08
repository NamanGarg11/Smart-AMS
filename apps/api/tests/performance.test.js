import test from 'node:test';
import assert from 'node:assert/strict';
import { openArrivals, summarize, readLatencyGates } from '../scripts/performance/load.js';
import { parseOptions, childEnvironment, repository } from '../scripts/performance/config.js';

test('student query diagnostics are explicit and cannot select an arbitrary probe or target', () => {
  assert.equal(parseOptions(['--diagnostics=student-lectures']).diagnostics, 'student-lectures');
  assert.throws(() => parseOptions(['--diagnostics=other']));
  assert.throws(() => parseOptions(['--diagnostics=student-lectures', '--diagnostics=student-lectures']));
});

test('open arrivals drops late deadlines instead of queuing catch-up requests', async () => {
  let clock = 0;
  const calls = [];
  const result = await openArrivals({ count: 5, durationMs: 50, maxInflight: 2,
    now: () => clock, sleep: async ms => { clock += ms; },
    dispatch: async index => { calls.push(index); if (index === 0) clock += 25; } });
  assert.deepEqual(calls, [0, 2, 3, 4]);
  assert.deepEqual({ offered: result.offered, dispatched: result.dispatched, dropped: result.droppedLate },
    { offered: 5, dispatched: 4, dropped: 1 });
});

test('open arrivals bounds in-flight admission and waits for admitted work', async () => {
  let clock = 0;
  const complete = [];
  const run = openArrivals({ count: 4, durationMs: 40, maxInflight: 1,
    now: () => clock, sleep: async ms => { clock += ms; },
    dispatch: () => new Promise(resolve => complete.push(resolve)) });
  // Let the deterministic scheduler reach its settlement barrier.
  for (let i = 0; i < 20; i++) await Promise.resolve();
  assert.equal(complete.length, 1);
  complete[0]();
  const result = await run;
  assert.equal(result.dispatched, 1);
  assert.equal(result.droppedInflight, 3);
  assert.equal(result.maxInflightObserved, 1);
});

test('accounting separates accepted latency from fast rejections and retains denominators', () => {
  const result = summarize([
    { status: 200, body: { success: true }, ms: 800 },
    { status: 200, body: { success: true, alreadyMarked: true }, ms: 10 },
    { status: 429, ms: 2 }, { status: 503, ms: 3 }, { timeout: true, ms: 10000 },
    { status: 400, expired: true, ms: 4 }, { status: 403, ms: 5 },
  ], { offered: 9, dispatched: 7, droppedLate: 1, droppedInflight: 1, durationMs: 1000 });
  assert.equal(result.accepted, 1);
  assert.equal(result.successReplay, 1);
  assert.equal(result.acceptedLatencyMs.p95, 800);
  assert.equal(result.failureFractionOfOffered, 7 / 9);
  assert.equal(result.completed, 6);
  assert.equal(result.timeouts, 1);
  assert.equal(result.offeredRps, 9);
  assert.equal(result.achievedRps, 6);
});

test('only fixed synthetic scenarios and artifact output paths are accepted', () => {
  assert.deepEqual(parseOptions([]), { scenario: 'diagnostic', classes: 2, students: 10, durationMs: 10000 });
  assert.equal(parseOptions(['--scenario=classroom']).students, 50);
  for (const arg of ['--mongo-uri=mongodb://localhost/prod', '--target=http://example.com',
    '--seed-profile=baseline-volume', '--output=docs/results.json', '--scenario=other']) {
    assert.throws(() => parseOptions([arg]));
  }
  assert.equal(parseOptions(['--output=/tmp/perf.json']).output, '/tmp/perf.json');
  assert.throws(() => parseOptions(['--output=' + repository + '/new-source.js']));
  assert.throws(() => parseOptions(['--output=' + repository + '/README.md']));
  assert.equal(parseOptions(['--output=' + repository + '/artifacts/report.json']).output, repository + '/artifacts/report.json');
});

test('child environment is an allowlist with owned configuration overriding inherited secrets', () => {
  const env = childEnvironment({ uri: 'owned', directory: '/owned', origin: 'http://127.0.0.1:3000', key: 'a'.repeat(64) },
    { PATH: '/bin', HOME: '/actual', MONGODB_URI: 'actual', NODE_OPTIONS: '--import=bad',
      QR_SIGNING_KEYS: 'actual', TRUST_PROXY: 'true', DOTENV_CONFIG_PATH: '/actual/.env' });
  assert.equal(env.MONGODB_URI, 'owned');
  assert.equal(env.DOTENV_CONFIG_PATH, '/owned/absent.env');
  assert.equal(env.HOME, undefined);
  assert.equal(env.NODE_OPTIONS, undefined);
  assert.equal(env.TRUST_PROXY, '');
  assert.equal(env.PORT, '0');
});

test('a synchronous dispatch failure drains admitted work before rejection', async () => {
  let clock = 0, finish;
  let settled = false;
  const run = openArrivals({ count: 3, durationMs: 30, maxInflight: 2,
    now: () => clock, sleep: async ms => { clock += ms; }, dispatch: index => {
      if (index === 1) throw new Error('dispatch failed');
      return new Promise(resolve => { finish = resolve; });
    } });
  const observed = run.then(() => { settled = true; }, error => { settled = true; return error.message; });
  for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.equal(settled, false);
  finish();
  assert.equal(await observed, 'dispatch failed');
});

test('an arrival exactly one interval late drops, while the next deadline admits', async () => {
  let clock = 0;
  const calls = [];
  const result = await openArrivals({ count: 4, durationMs: 40, maxInflight: 2,
    now: () => clock, sleep: async ms => { clock += ms; },
    dispatch: async index => { calls.push(index); if (index === 0) clock = 30; } });
  assert.deepEqual(calls, [0, 3]);
  assert.equal(result.droppedLate, 2);
});

test('invalid scheduler limits fail before dispatch', async () => {
  for (const settings of [{ count: 0 }, { durationMs: 0 }, { maxInflight: 0 }]) {
    await assert.rejects(() => openArrivals({ count: 1, durationMs: 10, maxInflight: 1,
      ...settings, dispatch: async () => assert.fail('invalid schedule dispatched') }));
  }
});

test('baseline volume requires the explicit classroom pair and rejects conflicting options', () => {
  assert.equal(parseOptions(['--scenario=classroom', '--volume=baseline']).volume, 'baseline');
  for (const args of [['--volume=baseline'], ['--scenario=diagnostic', '--volume=baseline'],
    ['--scenario=classroom', '--volume=other'], ['--scenario=classroom', '--volume=baseline', '--volume=baseline']]) {
    assert.throws(() => parseOptions(args));
  }
});


test('each read route must pass p95 even when fast routes hide a slow route in the combined percentile', () => {
  const schedule = { offered: 1, dispatched: 1, durationMs: 1000 };
  const fast = Array.from({ length: 99 }, () => ({ status: 200, body: { success: true }, ms: 10 }));
  const slow = [{ status: 200, body: { success: true }, ms: 800 }];
  assert.equal(summarize([...fast, ...slow], { ...schedule, offered: 100 }).acceptedLatencyMs.p95, 10);
  const result = readLatencyGates({ profile: summarize(fast, schedule), lectures: summarize(slow, schedule),
    teacherDisplay: summarize(fast, schedule) });
  assert.deepEqual(result, { byRoute: { profile: true, lectures: false, teacherDisplay: true }, pass: false });
  assert.equal(readLatencyGates({ lectures: summarize([{ status: 200, body: { success: true }, ms: 500 }], schedule) }).pass, true);
  assert.deepEqual(readLatencyGates({ missing: summarize([], schedule) }), { byRoute: { missing: false }, pass: false });
  assert.equal(readLatencyGates({}).pass, false);
});

test('fractional early timer wakeups never dispatch before the scheduled deadline', async () => {
  let clock = 0;
  const calls = [];
  const result = await openArrivals({ count: 4, durationMs: 40, maxInflight: 2,
    now: () => clock, sleep: async ms => { clock += Math.max(0.01, ms - 0.17); },
    dispatch: async index => { calls.push({ index, at: clock }); } });
  assert.equal(result.dispatched, 4);
  assert.ok(calls.every(call => call.at >= call.index * 10), JSON.stringify(calls));
});

test('cancellation during an early wake stops waiting and dispatches no later arrival', async () => {
  let clock = 0;
  const controller = new AbortController(), calls = [];
  const result = await openArrivals({ count: 4, durationMs: 40, maxInflight: 2, signal: controller.signal,
    now: () => clock, sleep: async ms => { clock += ms - 0.17; controller.abort(); },
    dispatch: async index => calls.push(index) });
  assert.deepEqual(calls, [0]);
  assert.equal(result.droppedCancelled, 3);
});
