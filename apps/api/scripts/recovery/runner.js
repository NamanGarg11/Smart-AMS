import '../performance/isolate.js';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import mongoose from 'mongoose';
import connectDB from '../../src/config/database.js';
import { issueSession } from '../../src/utils/browserSessions.js';
import { createOwnedDatabase, seedFixtures } from '../performance/fixtures.js';
import { childEnvironment, repository } from '../performance/config.js';
import { snapshotOwned, restoreOwned, encode } from './archive.js';

const abort = new AbortController(), children = [], databases = [], timings = {};
process.once('SIGINT', () => abort.abort());
process.once('SIGTERM', () => abort.abort());
const origin = 'http://127.0.0.1:' + (10000 + randomBytes(2).readUInt16BE() % 50000), key = randomBytes(32).toString('hex');
let stage = 'options', archive, report;
const check = (condition, message) => { abort.signal.throwIfAborted(); if (!condition) throw new Error(message); };
const phase = name => { stage = name; process.stderr.write(JSON.stringify({ stage }) + '\n'); abort.signal.throwIfAborted(); };
const headers = issued => ({ Cookie: 'attendance_session=' + issued.token, 'X-CSRF-Token': issued.csrfToken });
// A single bounded child is smaller than changing the performance runner's two-replica load lifecycle.
async function start(owned) {
  abort.signal.throwIfAborted();
  const path = name => resolve(repository, 'apps/api', name);
  const child = fork(path('src/server.js'), [], { cwd: owned.directory,
    env: childEnvironment({ uri: owned.uri, directory: owned.directory, origin, key }),
    execArgv: ['--max-old-space-size=256', '--require', path('scripts/performance/probe.cjs')], stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  const entry = { child }; children.push(entry);
  for (const stream of [child.stdout, child.stderr]) stream.on('data', () => {});
  await new Promise((accept, reject) => {
    const timer = setTimeout(() => reject(new Error('API startup timeout')), 20000);
    child.on('message', message => { if (message.kind === 'ready') { entry.port = message.port; clearTimeout(timer); accept(); } });
    child.once('error', () => { clearTimeout(timer); reject(new Error('API startup failed')); });
    child.once('exit', () => { clearTimeout(timer); reject(new Error('API exited before startup')); });
  });
  check((await request(entry, '/health/ready')).status === 200, 'API readiness failed');
  return entry;
}
async function stop(entry) {
  if (entry.child.exitCode !== null || entry.child.signalCode !== null) return;
  const exited = once(entry.child, 'exit');
  entry.child.kill('SIGTERM');
  const timer = setTimeout(() => entry.child.kill('SIGKILL'), 31000);
  try { await exited; } finally { clearTimeout(timer); }
}
async function request(entry, path, session, method = 'GET', body) {
  abort.signal.throwIfAborted();
  const response = await fetch('http://127.0.0.1:' + entry.port + path, { method,
    signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]),
    headers: { 'Content-Type': 'application/json', Origin: origin, ...session },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() };
}
async function reads(api, student) {
  const result = [];
  for (const path of ['/api/auth/profile', '/api/attendance/student', '/api/lectures/student']) {
    const response = await request(api, path, student);
    check(response.status === 200 && response.body.success, 'Authenticated synthetic read failed'); result.push(response.body);
  }
  return JSON.stringify(result);
}
try {
  if (process.argv.length !== 2) throw new Error('Recovery accepts no source, target, volume or output arguments');
  const begin = performance.now();
  phase('source');
  const source = await createOwnedDatabase({ recovery: true }); databases.push(source);
  const fixture = await seedFixtures(source, { classes: 2, students: 10, signal: abort.signal });
  const { ObjectId, Int32, Long, Double, Decimal128, Binary, UUID, BSONRegExp } = mongoose.mongo.BSON;
  const edge = { _id: new ObjectId(), date: new Date(1700000000123), int: new Int32(7), long: Long.fromString('9007199254740993'),
    double: new Double(2), negativeZero: new Double(-0), nan: new Double(NaN), decimal: Decimal128.fromString('12.30'),
    binary: new Binary(Buffer.from([0, 1]), 128), uuid: new UUID(), regexp: new BSONRegExp('synthetic', 'i') };
  await source.db.collection('recoverytypes').insertOne(edge);
  await source.db.collection('recoverytypes').createIndex({ date: 1 }, { name: 'typed_partial_ttl', expireAfterSeconds: 10,
    partialFilterExpression: { date: { $gte: new Date(0) } } });
  await connectDB(source.uri);
  const group = fixture.groups[0], student = group.students[0];
  const teacherSession = headers(await issueSession(group.teacher)), studentSession = headers(await issueSession(student));
  const api = await start(source);
  phase('source_http');
  const started = await request(api, `/api/lectures/${group.lecture._id}/start-qr`, teacherSession, 'POST');
  check(started.status === 200, 'QR start failed');
  const display = started.body.data;
  const mark = api => request(api, '/api/attendance/mark', studentSession, 'POST', { qrData: display.qrData });
  const marked = await mark(api), durableId = marked.body?.data?.attendance?._id;
  check(marked.status === 200 && durableId, 'Fresh scan failed');
  check((await request(api, '/api/qr/stop/' + display.sessionId, teacherSession, 'POST')).status === 200, 'Stop failed');
  const before = await reads(api, studentSession);
  phase('drain');
  await stop(api);
  check(api.child.exitCode === 0, 'Source API did not drain');
  await mongoose.disconnect();
  timings.sourceAndDrainMs = performance.now() - begin;
  phase('capture');
  let clock = performance.now();
  archive = await snapshotOwned(source, { signal: abort.signal });
  timings.captureMs = performance.now() - clock;
  phase('target');
  const target = await createOwnedDatabase({ recovery: true }); databases.push(target);
  phase('restore'); clock = performance.now();
  const recovery = await restoreOwned(archive, target, { signal: abort.signal });
  const restoredEdge = await target.db.collection('recoverytypes').findOne({}, { promoteValues: false, promoteLongs: false, bsonRegExp: true });
  check(encode(restoredEdge) === encode(edge), 'Typed BSON verification failed');
  timings.restoreAndVerifyMs = performance.now() - clock;
  // Full native comparison precedes HTTP: quota/session middleware may write to the target.
  phase('target_http');
  const restoredApi = await start(target);
  check(await reads(restoredApi, studentSession) === before, 'Retained profile/history identity or statistics changed');
  const replay = await mark(restoredApi);
  check(replay.status === 200 && replay.body.alreadyMarked && replay.body.data.attendance._id === durableId, 'Stopped replay identity changed');
  check(await target.db.collection('attendances').countDocuments({ studentId: student._id, lectureId: group.lecture._id }) === 1, 'Duplicate attendance');
  timings.totalBeforeCleanupMs = performance.now() - begin;
  report = { schemaVersion: 1, classification: 'synthetic-local-logical-recovery', fixture: { classes: 2, studentsPerClass: 10 },
    config: { parentHeapMiB: 384, apiHeapMiB: 256, mongoCacheMiB: 256, mongodb: '8.2.6', ttlDisabledOnBoth: true, batchLimit: 1000 },
    recovery, validatedTypes: ['Date', 'ObjectId', 'Int32', 'Long', 'Double', 'negative zero', 'NaN', 'Decimal128', 'Binary subtype 128', 'UUID subtype 4', 'BSONRegExp'],
    smoke: { retainedProfileAndHistory: true, stoppedReplayIdentity: true, noDuplicateAttendance: true, originalApiDrained: true },
    timings, releaseCapacityProven: false };
} catch {
  report = { schemaVersion: 1, classification: 'synthetic-local-logical-recovery', failed: true, stage,
    code: abort.signal.aborted ? 'RECOVERY_CANCELLED' : 'RECOVERY_FAILED', cancelled: abort.signal.aborted, releaseCapacityProven: false };
  process.exitCode = 1;
} finally {
  const failures = [];
  for (const entry of children) try { await stop(entry); } catch { failures.push('api'); }
  try { await mongoose.disconnect(); } catch { failures.push('mongoose'); }
  try { await archive?.close(); } catch { failures.push('archive'); }
  for (const owned of databases.reverse()) try { await owned.close(); } catch { failures.push('database'); }
  const absent = async path => { try { await access(path); return false; } catch (error) { return error.code === 'ENOENT'; } };
  const removed = await Promise.all([...databases.map(owned => owned.directory), ...(archive ? [archive.directory] : [])].map(absent));
  const processesExited = children.every(entry => entry.child.exitCode !== null || entry.child.signalCode !== null);
  report.cleanup = { complete: !failures.length && removed.every(Boolean) && processesExited, privateDirectoriesRemoved: removed.every(Boolean), apiProcessesExited: processesExited };
  if (!report.cleanup.complete) process.exitCode = 1;
}
process.stdout.write(JSON.stringify(report, null, 2) + '\n');
