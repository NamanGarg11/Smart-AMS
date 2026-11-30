import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import * as config from '../scripts/performance/config.js';
import { encode, decode, normalizeIndex, snapshotOwned, restoreOwned } from '../scripts/recovery/archive.js';
const { Int32, Long, Double, Decimal128, Binary, UUID, BSONRegExp, ObjectId } = mongoose.mongo.BSON;
test('canonical archive codec preserves BSON numeric widths and special values', () => {
  const row = { _id: new ObjectId(), date: new Date(1700000000123), int: new Int32(3), long: Long.fromString('9007199254740993'),
    double: new Double(2), minusZero: new Double(-0), nan: new Double(NaN), decimal: Decimal128.fromString('12.30'),
    binary: new Binary(Buffer.from([1, 2]), 128), uuid: new UUID(), regexp: new BSONRegExp('test', 'i') };
  const result = decode(encode(row));
  assert.equal(encode(result), encode(row));
  for (const key of ['int', 'long', 'double', 'minusZero', 'nan', 'decimal', 'binary', 'uuid', 'regexp'])
    assert.equal(result[key]._bsontype, row[key]._bsontype);
  assert.equal(result.binary.sub_type, 128);
  assert.equal(result.uuid.sub_type, 4);
  assert.equal(Object.is(result.minusZero.value, -0), true);
  assert.equal(Number.isNaN(result.nan.value), true);
  assert.equal(result.date.getTime(), row.date.getTime());
});
test('index normalization preserves ordered keys and typed partial dates, rejects unknown metadata', () => {
  const index = { v: 2, ns: 'private', name: 'partial', key: { b: 1, a: -1 }, unique: true,
    partialFilterExpression: { date: { $gt: new Date(0) } } };
  const normalized = normalizeIndex(index);
  assert.deepEqual(Object.keys(normalized.key), ['b', 'a']);
  assert.equal(decode(encode(normalized)).partialFilterExpression.date.$gt.getTime(), 0);
  assert.equal(normalized.v, undefined);
  assert.throws(() => normalizeIndex({ ...index, unsupported: true }), /Unsupported/);
  assert.notEqual(encode(normalized), encode(normalizeIndex({ ...index, key: { a: -1, b: 1 } })));
});
test('archive operations reject forged ownership before database or filesystem access', async () => {
  await assert.rejects(snapshotOwned({}), /own/);
  await assert.rejects(restoreOwned({}, {}), /own|archive/);
});

test('recovery selection accepts only the fixed baseline opt-in and keeps the small default', () => {
  assert.equal(typeof config.parseRecoveryOptions, 'function');
  assert.deepEqual(config.parseRecoveryOptions([]), { classes: 2, students: 10 });
  assert.deepEqual(config.parseRecoveryOptions(['--volume=baseline']), { classes: 20, students: 50, volume: 'baseline' });
  for (const args of [['--volume=small'], ['--volume=baseline', '--volume=baseline'], ['--volume', 'baseline'],
    ['--target=x'], ['--uri=mongodb://localhost/test'], ['--archive=x'], ['--output=/tmp/x'],
    ['--volume=baseline', '--classes=20'], ['--scenario=classroom'], ['--volume=baseline ']])
    assert.throws(() => config.parseRecoveryOptions(args));
});
test('full recovery reserves space for both databases and the complete private archive', () => {
  assert.equal(typeof config.assertRecoverySpace, 'function');
  const stats = gib => ({ bavail: gib * 1024 ** 3, bsize: 1 });
  for (const [stage, minimum] of [['source', 15], ['capture', 10], ['target', 5]]) {
    assert.throws(() => config.assertRecoverySpace(stats(minimum - 0.001), stage), /disk/i);
    assert.equal(config.assertRecoverySpace(stats(minimum), stage), minimum * 1024 ** 3);
  }
  assert.throws(() => config.assertRecoverySpace(stats(100), 'unexpected'));
});
