import '../performance/isolate.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, stat, access } from 'node:fs/promises';
import mongoose from 'mongoose';
import { createOwnedDatabase, seedFixtures } from '../performance/fixtures.js';
import { snapshotOwned, restoreOwned, verifyOwned, encode } from './archive.js';
const { Int32, Long, Double, Decimal128, Binary, UUID, ObjectId } = mongoose.mongo.BSON;

test('owned native recovery preserves types, all content/indexes and refuses unsafe or corrupt restores', { timeout: 120000 }, async () => {
  let source, target, archive;
  try {
    source = await createOwnedDatabase({ recovery: true, volume: 'baseline' });
    assert.equal(source.db.client.options.socketTimeoutMS, 125000);
    target = await createOwnedDatabase();
    assert.equal((await target.db.admin().command({ getParameter: 1, ttlMonitorEnabled: 1 })).ttlMonitorEnabled, true);
    await assert.rejects(snapshotOwned(target), /TTL-disabled/);
    await target.close();
    target = await createOwnedDatabase({ recovery: true });
    assert.equal(target.db.client.options.socketTimeoutMS, 10000);
    const fixture = await seedFixtures(source, { classes: 1, students: 2 });
    const originalLecture = await source.db.collection('lectures').findOne({ _id: fixture.groups[0].lecture._id });
    assert.match(originalLecture.identityDay, /^\d{4}-\d{2}-\d{2}$/);
    const collection = source.db.collection('recoverytypes');
    await collection.insertOne({ _id: new ObjectId(), int: new Int32(7), long: Long.fromString('9007199254740993'),
      double: new Double(2), negativeZero: new Double(-0), nan: new Double(NaN), date: new Date(1700000000123),
      decimal: Decimal128.fromString('12.30'), binary: new Binary(Buffer.from([0, 1]), 128), uuid: new UUID(), key: 'one' });
    await collection.createIndex({ date: 1 }, { name: 'typed_partial_ttl', expireAfterSeconds: 10,
      partialFilterExpression: { date: { $gte: new Date(0) }, int: { $gte: new Int32(0) } } });
    await collection.createIndex({ key: 1 }, { unique: true });
    await source.db.createCollection('unrelated');
    // Cross more than one cursor batch with mixed BSON _id types. Range keyset
    // pagination would silently miss a later type through Mongo type bracketing.
    const mixed = Array.from({ length: 1005 }, (_, n) => ({ _id: n, synthetic: true }));
    mixed.push({ _id: 'synthetic-string' }, { _id: new ObjectId() });
    await source.db.collection('mixedids').insertMany(mixed.slice(0, 1000));
    await source.db.collection('mixedids').insertMany(mixed.slice(1000));
    archive = await snapshotOwned(source, { volume: 'baseline' });
    assert.equal((await stat(archive.directory)).mode & 0o777, 0o700);
    const manifest = JSON.parse(await readFile(archive.directory + '/manifest.json', 'utf8'));
    const identityIndex = manifest.collections.find(entry => entry.name === 'lectures').indexes
      .find(index => index.name === 'lecture_identity_unique');
    assert.equal(identityIndex.unique, true);
    assert.deepEqual(mongoose.mongo.BSON.EJSON.deserialize(identityIndex.key),
      { teacherId: 1, lectureNumber: 1, class: 1, section: 1, identityDay: 1 });
    assert.equal(identityIndex.partialFilterExpression, undefined);
    for (const entry of manifest.collections) assert.equal((await stat(archive.directory + '/' + entry.file)).mode & 0o777, 0o600);
    await assert.rejects(restoreOwned(archive, source), /different/);
    await assert.rejects(restoreOwned(archive, { ...target }), /own/);
    await target.db.collection('users').createIndex({ synthetic: 1 }, { name: 'conflicting_target' });
    await assert.rejects(restoreOwned(archive, target), /Conflicting/);
    assert.equal(await target.db.collection('users').countDocuments(), 0);
    await target.close();
    target = await createOwnedDatabase({ recovery: true });
    await target.db.collection('unrelated').insertOne({ synthetic: true });
    await assert.rejects(restoreOwned(archive, target), /empty/);
    await target.db.collection('unrelated').deleteMany({}); // Test-owned fixture only; production helper never clears.
    const entry = manifest.collections.find(item => item.name === 'recoverytypes');
    const path = archive.directory + '/' + entry.file, original = await readFile(path);
    await writeFile(path, original.subarray(0, original.length - 1));
    await assert.rejects(restoreOwned(archive, target), /archive|digest|truncat/i);
    assert.equal(await target.db.collection('recoverytypes').countDocuments(), 0);
    await writeFile(path, Buffer.concat([original, Buffer.from('corrupt')]));
    await assert.rejects(restoreOwned(archive, target), /archive|digest|truncat/i);
    await writeFile(path, original);
    await restoreOwned(archive, target);
    assert.equal((await verifyOwned(archive, target)).verified, true);
    assert.equal(await target.db.collection('mixedids').countDocuments(), 1007);
    assert.equal(await target.db.collection('mixedids').countDocuments({ _id: { $type: 'string' } }), 1);
    assert.equal(await target.db.collection('mixedids').countDocuments({ _id: { $type: 'objectId' } }), 1);
    assert.equal(encode(await target.db.collection('lectures').findOne({ _id: originalLecture._id })), encode(originalLecture));
    const { _id: originalId, ...duplicateLecture } = originalLecture;
    await assert.rejects(target.db.collection('lectures').insertOne(duplicateLecture), error => error.code === 11000);
    const read = db => db.collection('recoverytypes').findOne({}, { promoteValues: false, promoteLongs: false, bsonRegExp: true });
    assert.equal(encode(await read(source.db)), encode(await read(target.db)));
    await assert.rejects(target.db.collection('recoverytypes').insertOne({ key: 'one' }), error => error.code === 11000);
    await assert.rejects(restoreOwned(archive, target), /empty/);
    await source.db.createCollection('unsupported', { validator: { synthetic: { $type: 'string' } } });
    await assert.rejects(snapshotOwned(source), /Unsupported collection/);
  } finally {
    const path = archive?.directory;
    await archive?.close();
    if (path) await assert.rejects(access(path));
    await target?.close(); await source?.close();
    for (const owned of [source, target]) if (owned) await assert.rejects(access(owned.directory));
  }
});
