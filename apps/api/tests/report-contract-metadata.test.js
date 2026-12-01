import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contract, operationRequests } from '../scripts/planner-contract.js';

const operations = [
  ['/api/attendance/student', 'getStudentAttendance'],
  ['/api/attendance/student/{studentId}', 'getTeacherStudentAttendance'],
  ['/api/attendance/lecture/{lectureId}', 'getLectureAttendance'],
  ['/api/attendance/report', 'getAttendanceReport'],
];

test('four report GETs require cookies without unsafe headers and document actual error statuses', () => {
  for (const [path, id] of operations) {
    const operation = contract.paths[path].get;
    assert.equal(operation.operationId, id);
    assert.deepEqual(operation.security, [{ productionSession: [] }, { developmentSession: [] }]);
    assert.deepEqual(operation.parameters.filter(p => p.in === 'header'), []);
    assert.deepEqual(operationRequests[id], {});
    const expected = ['200', '400', '401', '403', '413', '429', '500', '503', '504'];
    if (id === 'getLectureAttendance') expected.push('404');
    assert.deepEqual(Object.keys(operation.responses).sort(), expected.sort());
    for (const parameter of operation.parameters.filter(p => p.in === 'path')) {
      assert.equal(parameter.required, true);
      assert.deepEqual(parameter.schema, { $ref: '#/components/schemas/QRObjectId' });
    }
  }
});

test('report query types match numeric callers while wire descriptions preserve strict scalar serialization', () => {
  for (const [path, id] of operations) {
    const parameters = contract.paths[path].get.parameters.filter(p => p.in === 'query');
    if (id === 'getLectureAttendance') { assert.deepEqual(parameters, []); continue; }
    assert.deepEqual(parameters.map(p => p.name), ['page', 'limit', 'startDate', 'endDate', 'subject', 'class', 'section']);
    assert.deepEqual(parameters[0].schema, { type: 'integer', minimum: 1, maximum: 100000, default: 1 });
    assert.deepEqual(parameters[1].schema, { type: 'integer', minimum: 1, maximum: 100, default: 10 });
    assert.match(contract.paths[path].get.description, /unknown query keys are ignored/);
  }
});
