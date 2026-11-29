import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { readQRKeys, deriveQR, verifyQR } from '../src/utils/qrProtocol.js';

const secret = '11'.repeat(32);
const env = { QR_ACTIVE_KEY_ID: 'key_a', QR_SIGNING_KEYS: JSON.stringify({ key_a: secret, key_b: '22'.repeat(32) }) };
const session = { sessionId: '11111111-1111-4111-8111-111111111111',
  lectureId: 'aaaaaaaaaaaaaaaaaaaaaaaa', teacherId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
  protocol: 'hmac-v1', keyId: 'key_a', startTime: new Date(600000), endTime: new Date(660000), isActive: true };

test('keyring rejects absent, weak, operator-shaped and unknown active keys without echoing secrets', () => {
  for (const config of [{}, { ...env, QR_ACTIVE_KEY_ID: 'missing' },
    { ...env, QR_ACTIVE_KEY_ID: '$bad' }, { ...env, QR_SIGNING_KEYS: '[]' },
    { ...env, QR_SIGNING_KEYS: '{bad-json' },
    { ...env, QR_SIGNING_KEYS: JSON.stringify({ key_a: 'private-invalid-key' }) }]) {
    assert.throws(() => readQRKeys(config), error => /QR.*key/i.test(error.message) && !error.message.includes('private-invalid-key'));
  }
});

test('signed QR has the documented canonical digest and a pinned key across rotation', () => {
  const ring = readQRKeys(env);
  const display = deriveQR(session, 606001, ring);
  assert.ok(display);
  const expected = createHmac('sha256', Buffer.from(secret, 'hex'))
    .update('["smart-attendance/qr","hmac-v1","11111111-1111-4111-8111-111111111111","aaaaaaaaaaaaaaaaaaaaaaaa","key_a",101]').digest('hex');
  assert.equal(display.token, expected);
  assert.equal(display.timestamp, 606000);
  assert.equal(display.nextRotationAt, 612000);
  assert.equal(deriveQR(session, 606002, readQRKeys({ ...env, QR_ACTIVE_KEY_ID: 'key_b' })).token, expected);
  assert.equal(JSON.stringify(display).includes(secret), false);
});

test('current and previous slots pass; future, stale, altered binding and malformed signatures fail', () => {
  const ring = readQRKeys(env);
  const scan = deriveQR(session, 606001, ring);
  assert.equal(verifyQR(scan, session, 606002, ring), true);
  assert.equal(verifyQR(scan, session, 612001, ring), true);
  for (const now of [600001, 618001, 660000]) assert.equal(verifyQR(scan, session, now, ring), false);
  for (const change of [{ token: 'bad' }, { token: '0'.repeat(64) }, { keyId: 'key_b' }, { slot: 102 },
    { timestamp: 606001 }, { lectureId: 'cccccccccccccccccccccccc' },
    { teacherId: 'cccccccccccccccccccccccc' }, { sessionId: '22222222-2222-4222-8222-222222222222' }]) {
    assert.equal(verifyQR({ ...scan, ...change }, session, 606002, ring), false);
  }
  assert.equal(verifyQR(scan, { ...session, isActive: false }, 606002, ring), false);
  assert.equal(verifyQR(scan, session, 606002, readQRKeys({ QR_ACTIVE_KEY_ID: 'key_b', QR_SIGNING_KEYS: JSON.stringify({ key_b: '22'.repeat(32) }) })), false);
});
