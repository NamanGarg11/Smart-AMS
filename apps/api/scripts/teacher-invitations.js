import { constants } from 'node:fs';
import { open, lstat, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { prepareTeacherInvitation, validateTeacherInvitation } from '../src/services/teacherInvitationService.js';

function options(args) {
  const result = { apply: false };
  const seen = new Set();
  for (const value of args) {
    const match = /^--(input|output|origin|operator)=(.+)$/.exec(value);
    const key = value === '--apply' ? 'apply' : match?.[1];
    if (!key || seen.has(key)) throw new Error('Invalid options');
    seen.add(key); result[key] = key === 'apply' ? true : match[2];
  }
  if (!result.input || !result.output || !result.origin || !result.operator?.trim() || result.operator.trim().length > 100) {
    throw new Error('Missing invitation options');
  }
  const origin = new URL(result.origin);
  if (origin.origin !== result.origin || origin.protocol !== 'https:') throw new Error('Invalid invitation origin');
  if (resolve(result.input) === resolve(result.output)) throw new Error('Input and output must differ');
  return result;
}

export async function issueTeacherInvitation(args, uri) {
  const config = options(args);
  const input = await open(config.input, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let submitted;
  try {
    const details = await input.stat();
    if (!details.isFile() || details.size > 16384) throw new Error('Invalid input file');
    submitted = JSON.parse(await input.readFile('utf8'));
  } finally { await input.close(); }
  if (!submitted || Object.getPrototypeOf(submitted) !== Object.prototype ||
      Object.keys(submitted).some(key => !['email', 'employeeId', 'department', 'lifetimeHours'].includes(key))) {
    throw new Error('Invalid invitation input');
  }
  const invitation = { ...submitted, issuerIdentity: config.operator };
  validateTeacherInvitation(invitation);
  // Validate output safety even in the default dry-run; never truncate an
  // existing file or follow an output symlink.
  try { await lstat(config.output); throw new Error('Output already exists'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!config.apply) return { applied: false, validated: true };
  if (!uri) throw new Error('Missing database connection');
  const prepared = prepareTeacherInvitation(invitation);
  const file = await open(config.output, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  let client, applied = false;
  try {
    await file.writeFile(JSON.stringify({ registrationUrl: config.origin + '/auth/register#invite=' + prepared.token,
      expiresAt: prepared.record.expiresAt.toISOString() }) + '\n');
    await file.sync();
    client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000,
      waitQueueTimeoutMS: 1000, socketTimeoutMS: 5000 });
    await client.connect();
    await client.db().collection('teacherinvitations').insertOne(prepared.record);
    applied = true;
    return { applied: true, validated: true };
  } finally {
    await file.close();
    if (client) await client.close();
    if (!applied) await unlink(config.output);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  dotenv.config({ quiet: true });
  try {
    console.log(JSON.stringify(await issueTeacherInvitation(process.argv.slice(2), process.env.MONGODB_URI)));
  } catch {
    // Inputs and driver errors may contain PII, connection details or tokens.
    console.error(JSON.stringify({ error: 'Teacher invitation issuance failed' }));
    process.exitCode = 1;
  }
}
