import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, readFile, stat, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';

const script = resolve('scripts/teacher-invitations.js');
const run = (args, uri = 'mongodb://127.0.0.1:1/no_connection_expected') => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [script, ...args], { env: { ...process.env, MONGODB_URI: uri } });
  let stdout = '', stderr = '';
  child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; });
  child.once('error', reject); child.once('exit', code => resolve({ code, stdout, stderr }));
});
const input = { email: ' First.Last+tag@googlemail.com ', employeeId: ' T900 ', department: ' Science ', lifetimeHours: 1 };

describe('teacher invitation operator CLI', { concurrency: false }, () => {
  let directory, inputPath, outputPath;
  before(async () => {
    directory = await mkdtemp(join(tmpdir(), 'sih-invitation-cli-'));
    inputPath = join(directory, 'input.json'); outputPath = join(directory, 'invitation.json');
    await writeFile(inputPath, JSON.stringify(input), { mode: 0o600 });
  });
  after(async () => { if (directory) await rm(directory, { recursive: true, force: true }); });
  const args = () => [`--input=${inputPath}`, `--output=${outputPath}`, '--origin=https://attendance.example.edu', '--operator=Synthetic Registrar'];

  test('default dry-run validates the plan without connecting, allocating tokens or creating output', async () => {
    const result = await run(args());
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { applied: false, validated: true });
    await assert.rejects(stat(outputPath), { code: 'ENOENT' });
    assert.equal(result.stdout.includes(input.email.trim()), false);
  });

  test('unknown/repeated options, missing issuer, bad origin and output overwrite are refused without secrets', async () => {
    for (const options of [[...args(), '--token=synthetic-secret'], [...args(), '--apply', '--apply'],
      args().filter(value => !value.startsWith('--operator=')), args().map(value => value.startsWith('--origin=') ? '--origin=https://attendance.example.edu/path?secret=synthetic-secret' : value)]) {
      const result = await run(options);
      assert.equal(result.code, 1); assert.equal(result.stdout + result.stderr === '', false);
      for (const secret of ['synthetic-secret', 'mongodb://', input.email.trim()]) assert.equal((result.stdout + result.stderr).includes(secret), false);
    }
    await writeFile(outputPath, 'preserved', { mode: 0o600 });
    try {
      const result = await run([...args(), '--apply']);
      assert.equal(result.code, 1); assert.equal(await readFile(outputPath, 'utf8'), 'preserved');
    } finally { await rm(outputPath); }
  });

  test('input symlinks, oversized input, and unscoped keys are rejected before connecting', async () => {
    const target = join(directory, 'input-link.json'); await symlink(inputPath, target);
    assert.equal((await run(args().map(value => value.startsWith('--input=') ? `--input=${target}` : value))).code, 1);
    try {
      for (const value of ['x'.repeat(16385), JSON.stringify({ ...input, role: 'teacher' })]) {
        await writeFile(inputPath, value);
        assert.equal((await run(args())).code, 1);
      }
    } finally { await writeFile(inputPath, JSON.stringify(input)); }
  });

  test('explicit apply stores only the hash and writes an exclusive mode-0600 fragment link with issuer audit', async () => {
    const replica = await MongoMemoryReplSet.create({ binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
      replSet: { count: 1, storageEngine: 'wiredTiger' } });
    const client = new mongoose.mongo.MongoClient(replica.getUri());
    try {
      await client.connect();
      const result = await run([...args(), '--apply'], replica.getUri());
      assert.equal(result.code, 0, result.stderr); assert.deepEqual(JSON.parse(result.stdout), { applied: true, validated: true });
      const delivered = JSON.parse(await readFile(outputPath, 'utf8'));
      assert.equal((await stat(outputPath)).mode & 0o777, 0o600);
      const url = new URL(delivered.registrationUrl);
      assert.equal(url.pathname, '/auth/register'); assert.equal(url.search, ''); assert.match(url.hash, /^#invite=[A-Za-z0-9_-]{43}$/);
      const token = url.hash.slice('#invite='.length);
      const stored = await client.db().collection('teacherinvitations').findOne();
      assert.equal(stored.email, 'firstlast@gmail.com'); assert.equal(stored.employeeId, 'T900'); assert.equal(stored.department, 'Science');
      assert.equal(stored.issuerIdentity, 'Synthetic Registrar'); assert.equal(JSON.stringify(stored).includes(token), false);
      assert.equal((result.stdout + result.stderr).includes(token), false);
      assert.equal(await client.db().collection('teacherinvitations').countDocuments(), 1);
      assert.equal((await run([...args(), '--apply'], replica.getUri())).code, 1);
      assert.equal(await client.db().collection('teacherinvitations').countDocuments(), 1);
    } finally { await client.close(); await replica.stop(); await rm(outputPath, { force: true }); }
  });
});
