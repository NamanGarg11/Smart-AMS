import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contract, operationRequests } from '../scripts/planner-contract.js';

const operations = [
  ['/api/lectures', 'post', 'createLecture'], ['/api/lectures', 'get', 'getTeacherLectures'],
  ['/api/lectures/student', 'get', 'getStudentLectures'], ['/api/lectures/{id}', 'get', 'getLecture'],
  ['/api/lectures/{id}', 'put', 'updateLecture'], ['/api/lectures/{id}', 'delete', 'deleteLecture'],
];

test('six lecture operations require environment cookies and unsafe CSRF headers', () => {
  for (const [path, method, id] of operations) {
    const operation = contract.paths[path][method];
    assert.equal(operation.operationId, id);
    assert.deepEqual(operation.security, [{ productionSession: [] }, { developmentSession: [] }]);
    assert.deepEqual(operation.parameters.filter(p => p.in === 'header').map(p => [p.name, p.required]), method === 'get' ? [] : [['Origin', true], ['X-CSRF-Token', true]]);
    if (path.includes('{id}')) assert.deepEqual(operation.parameters.find(p => p.in === 'path').schema, { $ref: '#/components/schemas/QRObjectId' });
  }
});

test('canonical partial requests reject empty/server-owned fields without duplicating the input type', () => {
  for (const media of ['application/json', 'application/x-www-form-urlencoded']) {
    const validate = operationRequests.updateLecture[media];
    assert.equal(validate({ subject: 'Physics' }), true);
    for (const body of [{}, { identityDay: '2026-11-28' }, { teacherId: 'a'.repeat(24) }, { roster: [] }, { status: 'active' }]) assert.equal(validate(body), false);
  }
});
