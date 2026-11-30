import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { runRoot, repository } from '../performance/config.js';
function run(args = [], interrupt) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--max-old-space-size=384', 'apps/api/scripts/recovery/runner.js', ...args], { cwd: repository });
    let stdout = '', stderr = '', signalled = false;
    child.stdout.on('data', bytes => { stdout += bytes; });
    child.stderr.on('data', bytes => {
      stderr += bytes;
      if (!signalled && interrupt && stderr.includes('"stage":"' + interrupt + '"')) { signalled = true; child.kill('SIGINT'); }
    });
    child.once('error', reject);
    child.once('exit', code => { try { resolve({ code, result: JSON.parse(stdout), signalled }); } catch { reject(new Error('Missing redacted JSON recovery report')); } });
  });
}
test('small recovery retains authenticated profiles, history and stopped scan identity', { timeout: 120000 }, async () => {
  const { code, result } = await run();
  assert.equal(code, 0);
  assert.equal(result.recovery.verified, true);
  assert.equal(result.smoke.retainedProfileAndHistory, true);
  assert.equal(result.smoke.stoppedReplayIdentity, true);
  assert.equal(result.smoke.noDuplicateAttendance, true);
  assert.equal(result.cleanup.complete, true);
  assert.equal(result.releaseCapacityProven, false);
  for (const forbidden of ['mongodb://', 'attendance_session=', 'csrfToken', 'password', '"_id"']) assert.equal(JSON.stringify(result).includes(forbidden), false);
});
test('CLI refuses arbitrary source, target and archive inputs', { timeout: 10000 }, async () => {
  const { code, result } = await run(['--uri=mongodb://localhost/actual']);
  assert.equal(code, 1); assert.equal(result.stage, 'options'); assert.equal(result.cleanup.complete, true);
});
for (const interrupt of ['capture', 'restore']) test('SIGINT during owned ' + interrupt + ' cleans every run-owned process and archive', { timeout: 120000 }, async () => {
  const before = (await readdir(runRoot)).sort();
  const { code, result, signalled } = await run([], interrupt);
  assert.equal(signalled, true); assert.equal(code, 1); assert.equal(result.cancelled, true);
  assert.equal(result.cleanup.complete, true);
  assert.deepEqual((await readdir(runRoot)).sort(), before);
});
