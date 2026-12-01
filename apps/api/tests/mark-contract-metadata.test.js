import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contract, operationRequests, operationResponses } from '../scripts/planner-contract.js';

test('mark and retired retrieval retain cookie security, distinct methods and actual status sets', () => {
  const mark = contract.paths['/api/attendance/mark'].post;
  const retired = contract.paths['/api/attendance/qr/{sessionId}'].get;
  for (const operation of [mark, retired]) assert.deepEqual(operation.security, [{ productionSession: [] }, { developmentSession: [] }]);
  assert.equal(mark.operationId, 'markAttendance'); assert.equal(retired.operationId, 'getRetiredStudentQR');
  assert.deepEqual(mark.parameters.map(p => p.name), ['Origin','X-CSRF-Token']);
  assert.equal(mark.parameters.every(p => p.required && p.in === 'header'), true);
  assert.equal(retired.deprecated, true);
  assert.deepEqual(retired.parameters, [{ name: 'sessionId', in: 'path', required: true,
    description: 'Any nonempty route segment; deliberately no UUID pattern or session validation.', schema: { type: 'string', minLength: 1 } }]);
  assert.deepEqual(operationRequests.getRetiredStudentQR, {});
  assert.deepEqual(Object.keys(mark.responses).sort(), ['200','400','401','403','404','413','429','500','503','504']);
  assert.deepEqual(Object.keys(retired.responses).sort(), ['400','401','403','413','429','500','503','504']);
});

test('mark input permits ignored fields and documents validator presentation counts plus independent UTF-16 parsing bound', () => {
  const requests = operationRequests.markAttendance;
  assert.deepEqual(Object.keys(requests).sort(), ['application/json','application/x-www-form-urlencoded']);
  for (const validate of Object.values(requests)) {
    assert.equal(validate({ qrData: 'serialized QR payload', unknown: true }), true);
    for (const body of [{}, { qrData: 1 }, { qrData: null }, { qrData: {} }, []]) assert.equal(validate(body), false);
  }
  const property = contract.components.schemas.AttendanceMarkInput.properties.qrData;
  assert.equal(property.minLength, undefined); assert.equal(property.maxLength, undefined);
  assert.match(property.description, /surrogate pairs and variation-selector presentation sequences/);
  assert.match(property.description, /separately caps 4096 UTF-16/);
});

test('mark success is a distinct closed own-record wire schema with current corrected status and private evidence', () => {
  const schema = contract.components.schemas.AttendanceMarkRecord;
  assert.equal(schema.additionalProperties, false);
  assert.equal(schema.properties.lectureId.$ref, '#/components/schemas/QRObjectId');
  for (const key of ['ipAddress','userAgent','qrSessionId','qrProtocol','qrKeyId','qrSlot','acceptedAt','writePreparedAt','validationDelayMs','revision','lastCorrectedAt','lastCorrectedBy','__v']) {
    assert.ok(schema.properties[key], key); assert.equal(schema.required.includes(key), false, key);
  }
  const raw = { _id: '1'.repeat(24), studentId: '2'.repeat(24), lectureId: '3'.repeat(24), teacherId: '4'.repeat(24),
    studentName: 'Synthetic student', studentEmployeeId: 'S001', lectureName: 'Physics', class: 'BSc', section: 'A', teacherName: 'Teacher',
    status: 'absent', revision: 1, ipAddress: '192.0.2.1', userAgent: 'synthetic-agent', lastCorrectedBy: '4'.repeat(24), qrSessionId: null };
  const response = { success: true, alreadyMarked: true, message: 'Attendance already recorded for this lecture',
    data: { attendance: raw, lecture: { lectureName: 'Physics', subject: 'Physics', teacherName: 'Teacher', date: '2026-11-28T00:00:00.000Z', startTime: '09:00' } } };
  assert.equal(operationResponses.markAttendance[200](response), true);
  assert.equal(operationResponses.markAttendance[200]({ ...response, data: { ...response.data, attendance: { ...raw, actorReason: 'not on record' } } }), false);
  assert.equal(operationResponses.markAttendance[200]({ ...response, data: { ...response.data, attendance: { ...raw, status: 'excused' } } }), false);
});
