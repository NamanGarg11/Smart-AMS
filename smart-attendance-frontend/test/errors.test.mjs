import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AxiosError, AxiosHeaders } from 'axios';
import { getErrorMessage } from '../src/lib/errors.ts';

test('uses a server error message from an Axios response', () => {
  const error = new AxiosError('Request failed', 'ERR_BAD_REQUEST', undefined, undefined, {
    data: { message: 'Attendance already marked' }, status: 400, statusText: 'Bad Request',
    headers: {}, config: { headers: new AxiosHeaders() },
  });
  assert.equal(getErrorMessage(error, 'Fallback'), 'Attendance already marked');
});

test('uses ordinary errors and safely falls back for unknown thrown values', () => {
  assert.equal(getErrorMessage(new Error('Camera denied'), 'Fallback'), 'Camera denied');
  for (const error of [null, undefined, 'arbitrary throw', { message: 123 }]) {
    assert.equal(getErrorMessage(error, 'Fallback'), 'Fallback');
  }
});
