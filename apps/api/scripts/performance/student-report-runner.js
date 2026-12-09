import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, open } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export async function createPrivateReport() {
  const directory = await mkdtemp('/tmp/sih-student-report-');
  const path = directory + '/report.json';
  return { path, handle: await open(path, 'wx', 0o600) };
}

export async function checkpointReport(handle, report) {
  const contents = Buffer.from(JSON.stringify(report, null, 2));
  await handle.truncate(0);
  for (let offset = 0; offset < contents.length;) {
    const { bytesWritten } = await handle.write(contents, offset, contents.length - offset, offset);
    if (!bytesWritten) throw new Error('Report checkpoint failed');
    offset += bytesWritten;
  }
  await handle.sync();
}

async function run() {
  // Isolation must finish before importing application or database dependencies.
  await import('./isolate.js');
  const { default: mongoose } = await import('mongoose');
  const { default: connectDB } = await import('../../src/config/database.js');
  const { issueSession } = await import('../../src/utils/browserSessions.js');
  const { studentReport } = await import('../../src/utils/reportQueries.js');
  const { createOwnedDatabase, seedFixtures, reconcile } = await import('./fixtures.js');
  const { ownedRuntime } = await import('./owned-runtime.js');
  const { openArrivals, summarize } = await import('./load.js');
  const { runPhase, RouteLedger, plannedRoutes } = await import('./sustained.js');
  const { captureStudentReport, compareStudentReportPipelines, originalStudentReportPipelines, originalStudentReport, measureActualStudentReport } = await import('./student-report-queries.js');

  // Fixed owned baseline only: no URI, source path, rate, identity or sizing args.
  const output = await createPrivateReport();
  process.stdout.write(JSON.stringify({ artifact: output.path }) + '\n');
  const abort = new AbortController();
  process.once('SIGINT', () => abort.abort()); process.once('SIGTERM', () => abort.abort());
  let owned, runtime, phase = 'options';
  const deadline = setTimeout(() => abort.abort(), 600000);
  const report = { scenario: 'student-history-comparison', fixture: { users: 10000, lectures: 100000, attendances: 1000000 },
    calibrationOnly: true, sustainedAcceptanceProven: false };
  const checkpoint = () => checkpointReport(output.handle, report);
  const announce = () => process.stderr.write(JSON.stringify({ phase }) + '\n');
  const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

  try {
    phase = 'owned-full-volume-seed'; announce();
    owned = await createOwnedDatabase({ volume: 'baseline' });
    const fixture = await seedFixtures(owned, { classes: 20, students: 50, volume: 'baseline', signal: abort.signal });
    if (abort.signal.aborted) throw new Error('Cancelled');
    await connectDB(owned.uri + '&monitorCommands=true');
    phase = 'native-original-and-candidates'; announce();
    const capture = await captureStudentReport(owned, fixture.groups[0].students[0]);
    report.nativeBefore = await compareStudentReportPipelines(owned, originalStudentReportPipelines(fixture.groups[0].students[0], fixture.groups[0].students[0]));
    report.nativeAfter = await measureActualStudentReport(owned, capture.pipelines);
    for (const group of fixture.groups) assert.deepEqual(await studentReport(group.students[0], group.students[0], {}),
      await originalStudentReport(owned.db, group.students[0], group.students[0]));
    report.sameFixtureOriginalOracleEqual = { sampledLiveCohorts: fixture.groups.length, pass: true };
    report.originalDTO = { digest: digest(capture.result), historyRows: capture.result.pagination.total,
      statistics: capture.result.statistics, coverage: capture.result.coverage };
    await checkpoint();
    runtime = await ownedRuntime(owned); await runtime.start(0); await runtime.start(1);
    const targets = [];
    for (const group of fixture.groups) for (const student of group.students) {
      const issued = await issueSession(student);
      targets.push({ group, student, session: { Cookie: 'attendance_session=' + issued.token, 'X-CSRF-Token': issued.csrfToken } });
    }
    const wave = async label => {
      phase = label; announce();
      const samples = [], identities = new Set();
      // Warm both processes using distinct already-verified synthetic students.
      for (let n = 0; n < 20; n++) assert.equal((await runtime.http('/api/attendance/student', { session: targets[n].session })).status, 200);
      const schedule = await openArrivals({ count: 1000, durationMs: 5000, maxInflight: 64, signal: abort.signal,
        dispatch: async n => { identities.add(n); samples.push(await runtime.http('/api/attendance/student', { session: targets[n].session })); } });
      return { ...summarize(samples, schedule), distinctDispatchedStudents: identities.size,
        requestedStudents: 1000, fixedReadGateMs: 500, fixedScanGateMs: 750 };
    };
    report.after = await wave('after-1000-students-200rps');
    await checkpoint();
    phase = 'mixed-calibration-session-setup'; announce();
    for (const group of fixture.groups) {
      if (abort.signal.aborted) throw new Error('Cancelled');
      const issued = await issueSession(group.teacher);
      group.teacherSession = { Cookie: 'attendance_session=' + issued.token, 'X-CSRF-Token': issued.csrfToken };
      const started = await runtime.http(`/api/lectures/${group.lecture._id}/start-qr`,
        { method: 'POST', session: group.teacherSession });
      assert.equal(started.status, 200); group.display = started.body.data;
    }
    phase = 'mixed-1000-students-200rps-30s'; announce();
    const ledger = new RouteLedger(), identities = new Set(), attempts = new Map();
    const schedules = await runPhase({ durationMs: 30000, studentRps: 196, teacherRps: 4,
      users: 1000, teachers: 20, signal: abort.signal, dispatch: async event => {
        if (event.role === 'teacher') {
          const group = fixture.groups[event.identity];
          const response = await runtime.http('/api/qr/status/' + group.display.sessionId, { session: group.teacherSession });
          if (response.status === 200 && response.body.data.isActive) group.display = response.body.data;
          ledger.add('display', response);
        } else {
          identities.add(event.identity);
          const target = targets[event.identity], route = event.journey;
          const path = { profile: '/api/auth/profile', attendance: '/api/attendance/student', lectures: '/api/lectures/student' }[route];
          const response = route === 'scan'
            ? await runtime.http('/api/attendance/mark', { method: 'POST', session: target.session, body: { qrData: target.group.display.qrData } })
            : await runtime.http(path, { session: target.session });
          if (route === 'scan') {
            response.expired = response.status === 400 && /expir/i.test(response.body?.message || '');
            if (!attempts.has(event.identity)) attempts.set(event.identity, { student: target.student,
              lecture: target.group.lecture, dispatched: true, status: response.status,
              timeout: response.timeout, responseId: response.body?.data?.attendance?._id });
          }
          ledger.add(route, response);
        }
      } });
    const routes = ledger.report();
    for (const [route, offered] of Object.entries(plannedRoutes(schedules.student.offered, 1000, 0, schedules.teacher.offered))) {
      const row = routes[route] || { samples: 0, acceptedNew: 0, replay: 0 };
      routes[route] = { ...row, offered, dropped: offered - row.samples,
        failureFractionOfOffered: (offered - row.acceptedNew - row.replay) / offered };
    }
    report.mixedCalibration = { durationMs: 30000, studentRps: 196, teacherRps: 4,
      distinctDispatchedStudents: identities.size, schedules, routes,
      reconciliation: await reconcile(owned, [...attempts.values()]),
      faultInjected: false, sustainedAcceptanceProven: false };
    if (abort.signal.aborted) throw new Error('Cancelled');
    phase = 'complete'; report.complete = true;
  } catch (error) {
    report.complete = false; report.cancelled = abort.signal.aborted;
    report.failedPhase = phase; report.error = 'Owned student report diagnostic failed';
    process.exitCode = 1;
  } finally {
    clearTimeout(deadline);
    report.cleanupComplete = true;
    for (const close of [() => runtime?.close(), () => mongoose.disconnect(), () => owned?.close()]) {
      try { await close(); }
      catch {
        report.cleanupComplete = false; report.complete = false;
        report.error = 'Owned student report diagnostic cleanup failed'; process.exitCode = 1;
      }
    }
    try { await checkpoint(); } finally { await output.handle.close(); }
    process.stderr.write(JSON.stringify({ phase: report.cleanupComplete ? 'cleanup-complete' : 'cleanup-failed', complete: report.complete }) + '\n');
  }
}

export async function runDiagnostic(args) {
  if (args.length) throw new Error('Owned student report diagnostic requires no arguments');
  try { await run(); }
  catch { throw new Error('Owned student report diagnostic failed'); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runDiagnostic(process.argv.slice(2)).catch(error => {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  });
}
