import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contract, operationRequests } from '../scripts/planner-contract.js';
const base = '/api/attendance/lecture/{lectureId}/student/{studentId}/';

test('two correction/audit operations retain cookie security, IDs, unsafe headers and actual status sets', () => {
  for (const [suffix, method, id] of [['override','put','correctAttendance'], ['audit','get','getAttendanceAudit']]) {
    const op = contract.paths[base + suffix][method]; assert.equal(op.operationId, id);
    assert.deepEqual(op.security, [{ productionSession: [] }, { developmentSession: [] }]);
    assert.deepEqual(op.parameters.filter(p => p.in === 'path').map(p => p.name), ['lectureId','studentId']);
    for (const p of op.parameters.filter(p => p.in === 'path')) { assert.equal(p.required, true); assert.deepEqual(p.schema, { $ref: '#/components/schemas/QRObjectId' }); }
    assert.deepEqual(op.parameters.filter(p => p.in === 'header').map(p => p.name), method === 'put' ? ['Origin','X-CSRF-Token'] : []);
    assert.deepEqual(Object.keys(op.responses).sort(), ['200','400','401','403','404', ...(method === 'put' ? ['409'] : []),'413','429','500','503','504'].sort());
    if (method === 'get') assert.deepEqual(operationRequests[id], {});
  }
});

test('correction schema enforces closed JSON types and safe reviewed versions while describing UTF-16 trim rules', () => {
  const validate = operationRequests.correctAttendance['application/json'];
  const valid = { status: 'present', reason: 'Synthetic attendance verified', expectedRevision: null };
  assert.equal(validate(valid), true); assert.equal(validate({ ...valid, expectedRevision: Number.MAX_SAFE_INTEGER }), true);
  for (const body of [null, [], { ...valid, status: 'excused' }, { ...valid, expectedRevision: '0' }, { ...valid, expectedRevision: Number.MAX_SAFE_INTEGER + 1 },
    { ...valid, expectedRevision: -1 }, { ...valid, expectedRevision: 0.5 }, { ...valid, reason: {} }, { ...valid, actorId: 'untrusted' }, { status: 'late', reason: 'Synthetic reason' }]) assert.equal(validate(body), false);
  const reason = contract.components.schemas.AttendanceCorrectionInput.properties.reason;
  assert.equal(reason.type, 'string'); assert.equal(reason.minLength, undefined); assert.equal(reason.maxLength, undefined);
  assert.match(reason.description, /trim\(\).*UTF-16/);
});

test('audit query preserves bounded numeric callers and discloses validation-only filters and ignored unknown keys', () => {
  const op = contract.paths[base + 'audit'].get, params = op.parameters.filter(p => p.in === 'query');
  assert.deepEqual(params.map(p => p.name), ['page','limit','startDate','endDate','subject','class','section']);
  assert.deepEqual(params[0].schema, { type: 'integer', minimum: 1, maximum: 100000, default: 1 });
  assert.deepEqual(params[1].schema, { type: 'integer', minimum: 1, maximum: 100, default: 10 });
  for (const p of params.slice(2)) assert.match(p.description, /validated.*ignored/i);
  assert.match(op.description, /unknown query keys are ignored/);
  assert.match(op.description, /180\/account\/minute/);
  assert.match(contract.paths[base + 'override'].put.description, /60\/account\/minute/);
});
