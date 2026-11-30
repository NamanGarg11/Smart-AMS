import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Readable, Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createInterface } from 'node:readline';
import mongoose from 'mongoose';
import { performance } from 'node:perf_hooks';
import { assertRecoveryOwned } from '../performance/fixtures.js';
import { runRoot } from '../performance/config.js';

const archives = new WeakMap();
const baselineLimit = 1000001, archiveByteLimit = 5 * 1024 ** 3;
const typed = { promoteValues: false, promoteLongs: false, bsonRegExp: true };
export const encode = value => mongoose.mongo.BSON.EJSON.stringify(value, { relaxed: false });
export const decode = value => mongoose.mongo.BSON.EJSON.parse(value, { relaxed: false });
const allowedIndex = new Set(['name', 'key', 'unique', 'sparse', 'expireAfterSeconds', 'partialFilterExpression', 'collation', 'hidden']);
export function normalizeIndex(index) {
  const result = {};
  for (const key of Object.keys(index).sort()) {
    if (['v', 'ns'].includes(key)) continue;
    if (!allowedIndex.has(key)) throw new Error('Unsupported index option');
    result[key] = index[key]; // key field order and BSON partial-filter values remain significant.
  }
  return result;
}
async function ready(owned) {
  const db = assertRecoveryOwned(owned);
  if ((await db.admin().command({ getParameter: 1, ttlMonitorEnabled: 1 })).ttlMonitorEnabled !== false)
    throw new Error('TTL monitor must remain disabled');
  return db;
}
async function definitions(db) {
  const result = [];
  for await (const info of db.listCollections({}, { maxTimeMS: 5000 })) {
    if (info.type !== 'collection' || Object.keys(info.options || {}).length) throw new Error('Unsupported collection/view options');
    const indexes = (await db.collection(info.name).indexes({ ...typed, maxTimeMS: 5000 })).map(normalizeIndex).sort((a, b) => a.name.localeCompare(b.name));
    result.push({ name: info.name, indexes });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}
function cursor(db, name, baseline) {
  // A finite baseline ceiling preserves mixed BSON _id ordering without keyset type bracketing.
  return db.collection(name).find({}, { ...typed, batchSize: 100, maxTimeMS: 5000,
    ...(baseline ? { limit: baselineLimit + 1 } : {}) }).sort({ _id: 1 });
}
async function nativeCount(db, name, baseline) {
  const count = await db.collection(name).countDocuments({}, { hint: '_id_', maxTimeMS: 5000,
    ...(baseline ? { limit: baselineLimit + 1 } : {}) });
  if (baseline && count > baselineLimit) throw new Error('Baseline recovery document ceiling exceeded');
  return count;
}
async function digestFile(path, signal) {
  const hash = createHash('sha256'); let bytes = 0;
  await pipeline(createReadStream(path), new Writable({ write(chunk, encoding, done) { hash.update(chunk); bytes += chunk.length; done(); } }), { signal });
  return { sha256: hash.digest('hex'), bytes };
}
async function eachRow(path, visit, signal) {
  const input = createReadStream(path), lines = createInterface({ input, crlfDelay: Infinity });
  let count = 0;
  try {
    for await (const line of lines) { signal?.throwIfAborted(); if (!line) throw new Error('Invalid archive row'); await visit(decode(line)); count++; }
  } finally { lines.close(); input.destroy(); }
  return count;
}
async function checkedManifest(archive, signal) {
  const state = archives.get(archive);
  if (!state) throw new Error('Unknown owned archive');
  const raw = await readFile(state.directory + '/manifest.json', 'utf8');
  if (raw !== state.manifest) throw new Error('Archive manifest changed');
  const manifest = decode(raw);
  if (Number(manifest.version) !== 1) throw new Error('Unsupported archive version');
  for (const entry of manifest.collections) {
    const file = state.directory + '/' + entry.file;
    const digest = await digestFile(file, signal);
    if (digest.sha256 !== entry.sha256 || digest.bytes !== Number(entry.bytes)) throw new Error('Archive digest mismatch');
    const count = await eachRow(file, async () => {}, signal);
    if (count !== Number(entry.count)) throw new Error('Archive row count mismatch');
  }
  return { state, manifest };
}
export async function snapshotOwned(source, { signal, volume } = {}) {
  const db = await ready(source), collections = await definitions(db), baseline = volume === 'baseline';
  if (volume !== undefined && !baseline) throw new Error('Invalid recovery volume');
  const directory = await mkdtemp(runRoot + '/recovery-archive-');
  const close = () => rm(directory, { recursive: true, force: true });
  try {
    let archiveBytes = 0;
    for (const [index, entry] of collections.entries()) {
      signal?.throwIfAborted();
      entry.file = index + '.jsonl';
      const hash = createHash('sha256'); let count = 0, bytes = 0;
      const rows = cursor(db, entry.name, baseline);
      try {
        await pipeline(Readable.from(rows), new Transform({ writableObjectMode: true,
          transform(row, encoding, done) {
            const chunk = Buffer.from(encode(row) + '\n'); hash.update(chunk); count++; bytes += chunk.length; archiveBytes += chunk.length;
            if (baseline && (count > baselineLimit || archiveBytes > archiveByteLimit)) return done(new Error('Baseline archive ceiling exceeded'));
            done(null, chunk);
          } }), createWriteStream(directory + '/' + entry.file, { mode: 0o600, flags: 'wx' }), { signal });
      } finally { await rows.close(); }
      if (await nativeCount(db, entry.name, baseline) !== count) throw new Error('Source native count mismatch');
      Object.assign(entry, { count, bytes, sha256: hash.digest('hex') });
    }
    const manifest = encode({ version: 1, collections });
    await writeFile(directory + '/manifest.json', manifest, { flag: 'wx', mode: 0o600 });
    const archive = Object.freeze({ directory, close });
    archives.set(archive, { directory, manifest, source, baseline });
    await checkedManifest(archive, signal);
    return archive;
  } catch (error) { await close(); throw error; }
}
export async function restoreOwned(archive, target, { signal } = {}) {
  const started = performance.now();
  const db = await ready(target);
  const { state, manifest } = await checkedManifest(archive, signal);
  if (state.source === target || state.source.db === db || state.source.uri === target.uri) throw new Error('Restore requires a different owned database');
  const existing = await definitions(db);
  // Every collection is checked before ANY inserts, including collections absent from the archive.
  for (const entry of existing) if (await db.collection(entry.name).findOne({}, { projection: { _id: 1 }, maxTimeMS: 5000 })) throw new Error('Restore requires empty owned target');
  for (const entry of existing) {
    const expected = manifest.collections.find(item => item.name === entry.name);
    if (!expected) throw new Error('Target collection absent from archive');
    for (const index of entry.indexes) {
      const match = expected.indexes.find(item => item.name === index.name);
      if (!match || encode(match) !== encode(index)) throw new Error('Conflicting target index');
    }
  }
  const preflightMs = performance.now() - started, restoreStarted = performance.now();
  for (const entry of manifest.collections) {
    signal?.throwIfAborted();
    if (!existing.some(item => item.name === entry.name)) await db.createCollection(entry.name);
    const collection = db.collection(entry.name);
    for (const index of entry.indexes) {
      if (existing.find(item => item.name === entry.name)?.indexes.some(item => item.name === index.name)) continue;
      const { key, ...options } = index;
      const nativeKey = Object.fromEntries(Object.entries(key).map(([field, value]) => [field, typeof value === 'string' ? value : Number(value)]));
      // Driver validates these numeric option fields as JS numbers; BSON-valued filters remain untouched.
      if (options.expireAfterSeconds !== undefined) options.expireAfterSeconds = Number(options.expireAfterSeconds);
      await collection.createIndex(nativeKey, options);
    }
    let batch = [];
    await eachRow(state.directory + '/' + entry.file, async row => {
      batch.push(row);
      if (batch.length === 1000) { await collection.insertMany(batch); batch = []; }
    }, signal);
    if (batch.length) await collection.insertMany(batch);
  }
  const restoreDataAndIndexesMs = performance.now() - restoreStarted, verifyStarted = performance.now();
  const verified = await verifyOwned(archive, target, { signal });
  return { ...verified, timings: { preflightMs, restoreDataAndIndexesMs, verifyMs: performance.now() - verifyStarted } };
}
export async function verifyOwned(archive, target, { signal } = {}) {
  const db = await ready(target), { state, manifest } = await checkedManifest(archive, signal);
  const actual = await definitions(db), summary = [];
  if (actual.length !== manifest.collections.length) throw new Error('Restored collection mismatch');
  for (const entry of manifest.collections) {
    const definition = actual.find(item => item.name === entry.name);
    if (!definition || encode(definition.indexes) !== encode(entry.indexes)) throw new Error('Restored index mismatch');
    const hash = createHash('sha256'); let count = 0, bytes = 0;
    const rows = cursor(db, entry.name, state.baseline);
    try {
      for await (const row of rows) { signal?.throwIfAborted(); const chunk = Buffer.from(encode(row) + '\n'); hash.update(chunk); count++; bytes += chunk.length; }
    } finally { await rows.close(); }
    if (count !== Number(entry.count) || bytes !== Number(entry.bytes) || hash.digest('hex') !== entry.sha256) throw new Error('Restored content mismatch');
    if (await nativeCount(db, entry.name, state.baseline) !== count) throw new Error('Restored native count mismatch');
    summary.push({ collection: entry.name, count, bytes, sha256: entry.sha256, indexCount: entry.indexes.length });
  }
  return { verified: true, sourceNativeCountsVerified: true, documentBytesAndDigestsVerified: true, indexDefinitionsVerified: true, collections: summary };
}
