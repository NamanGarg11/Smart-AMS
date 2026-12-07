import { fork } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { repository, childEnvironment } from './config.js';
import { assertOwned } from './fixtures.js';

export async function ownedRuntime(owned) {
  assertOwned(owned);
  const children = [], current = [], origin = 'http://127.0.0.1:' + (10000 + randomBytes(2).readUInt16BE() % 50000);
  const env = childEnvironment({ uri: owned.uri, directory: owned.directory, origin, key: randomBytes(32).toString('hex') });
  const path = name => resolve(repository, 'apps/api', name);
  let cursor = 0;
  async function start(replica) {
    if (![0, 1].includes(replica) || current[replica] && current[replica].child.exitCode === null && current[replica].child.signalCode === null) throw new Error('Owned replica already running');
    const child = fork(path('src/server.js'), [], { cwd: owned.directory, env,
      execArgv: ['--max-old-space-size=256', '--require', path('scripts/performance/probe.cjs')], stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    const entry = { child, replica, requests: 0, resourceSampleCount: 0, maxRssBytes: 0, maxEventLoopP95Ms: 0,
      maxEventLoopDelayMs: 0, discardedLogBytes: 0 };
    current[replica] = entry; children.push(entry);
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { entry.discardedLogBytes += data.length; });
    child.on('message', message => {
      if (message.kind === 'resources') {
        entry.resourceSampleCount++; entry.cpuMicros = message.cpu;
        entry.maxRssBytes = Math.max(entry.maxRssBytes, message.rssBytes);
        entry.maxEventLoopP95Ms = Math.max(entry.maxEventLoopP95Ms, message.eventLoopP95Ms);
        entry.maxEventLoopDelayMs = Math.max(entry.maxEventLoopDelayMs, message.eventLoopMaxMs);
      } else if (message.kind === 'instrumentation') entry.instrumentation = { pool: message.pool, quota: message.quota };
    });
    await new Promise((ready, reject) => {
      const timer = setTimeout(() => reject(new Error('Owned API startup timeout')), 20000);
      child.on('message', message => { if (message.kind === 'ready') { entry.port = message.port; clearTimeout(timer); ready(); } });
      child.once('error', () => { clearTimeout(timer); reject(new Error('Owned API startup failed')); });
      child.once('exit', () => { clearTimeout(timer); reject(new Error('Owned API exited during startup')); });
    });
    return entry;
  }
  async function stop(replica, signal = 'SIGTERM') {
    const entry = current[replica]; if (!entry || entry.child.exitCode !== null || entry.child.signalCode !== null) return;
    const exited = once(entry.child, 'exit'); entry.child.kill(signal);
    const timer = setTimeout(() => entry.child.kill('SIGKILL'), 31000);
    try { await exited; } finally { clearTimeout(timer); }
  }
  async function http(path, { session, method = 'GET', body, replica } = {}) {
    const index = replica ?? cursor++ % 2, entry = current[index], begin = performance.now();
    if (!entry || !path.startsWith('/') || path.startsWith('//')) throw new Error('Owned request target required');
    entry.requests++;
    try {
      const response = await fetch(`http://127.0.0.1:${entry.port}${path}`, { method, signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', Origin: origin, ...session },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json(), ms: performance.now() - begin, replica: index,
        cookie: response.headers.getSetCookie().find(value => value.startsWith('attendance_session='))?.split(';')[0] };
    } catch (error) { return { transportError: true, timeout: error.name === 'TimeoutError', replica: index, ms: performance.now() - begin }; }
  }
  return { children, current, start, stop, http,
    report: () => children.map(({ child, port, ...entry }) => ({ ...entry, pid: child.pid, exitCode: child.exitCode, signalCode: child.signalCode })),
    close: async () => { await Promise.allSettled([stop(0), stop(1)]); } };
}
