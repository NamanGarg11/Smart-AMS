import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lstat, open, readFile, readdir, rename, rm, symlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createPrivateReport, checkpointReport, runDiagnostic } from '../scripts/performance/student-report-runner.js';

test('runner refuses arguments without workload startup or reflecting input', async () => {
  const artifacts = () => readdir('/tmp').then(names => names.filter(name => name.startsWith('sih-student-report-')).sort());
  const before = await artifacts();
  const secret = 'mongodb://private-user:private-token@private-host/private-db';
  await assert.rejects(runDiagnostic([secret]), {
    message: 'Owned student report diagnostic requires no arguments',
  });
  assert.deepEqual(await artifacts(), before);
});

test('private report checkpoints reuse an exclusive descriptor without following replaced paths', async () => {
  const first = await createPrivateReport(), second = await createPrivateReport();
  const directory = dirname(first.path), secondDirectory = dirname(second.path);
  try {
    assert.notEqual(directory, secondDirectory);
    assert.equal((await lstat(directory)).mode & 0o777, 0o700);
    assert.equal((await lstat(first.path)).mode & 0o777, 0o600);
    await assert.rejects(open(first.path, 'wx', 0o600), { code: 'EEXIST' });
    await checkpointReport(first.handle, { phase: 'long-placeholder-for-truncation', complete: false });
    await checkpointReport(first.handle, { complete: true });
    assert.deepEqual(JSON.parse(await readFile(first.path, 'utf8')), { complete: true });
    await checkpointReport(second.handle, { untouched: true });
    const moved = directory + '/original.json';
    await rename(first.path, moved);
    await symlink(second.path, first.path);
    await checkpointReport(first.handle, { replaced: true });
    assert.deepEqual(JSON.parse(await readFile(moved, 'utf8')), { replaced: true });
    assert.deepEqual(JSON.parse(await readFile(second.path, 'utf8')), { untouched: true });
  } finally {
    await first.handle.close(); await second.handle.close();
    await rm(directory, { recursive: true, force: true });
    await rm(secondDirectory, { recursive: true, force: true });
  }
});
