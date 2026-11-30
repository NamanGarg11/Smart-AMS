import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contract } from '../scripts/planner-contract.js';

const operations = [
  ['/api/lectures/{id}/start-qr', 'post', 'startQRSession', 'id', 'QRObjectId'],
  ['/api/qr/refresh/{sessionId}', 'post', 'refreshQRToken', 'sessionId', 'QRSessionId'],
  ['/api/qr/status/{sessionId}', 'get', 'getQRStatus', 'sessionId', 'QRSessionId'],
  ['/api/qr/stop/{sessionId}', 'post', 'stopQR', 'sessionId', 'QRSessionId'],
];

test('four teacher QR operations require environment cookie authentication and unsafe CSRF headers', () => {
  for (const [path, method, id, parameter, schema] of operations) {
    const operation = contract.paths[path][method];
    assert.equal(operation.operationId, id);
    assert.deepEqual(operation.security, [{ productionSession: [] }, { developmentSession: [] }]);
    assert.deepEqual(operation.parameters.find(p => p.in === 'path'), {
      name: parameter, in: 'path', required: true,
      description: operation.parameters[0].description, schema: { $ref: '#/components/schemas/' + schema },
    });
    assert.deepEqual(operation.parameters.filter(p => p.in === 'header').map(p => [p.name, p.required]),
      method === 'get' ? [] : [['Origin', true], ['X-CSRF-Token', true]]);
    assert.equal(operation.requestBody, undefined);
    for (const status of ['200', '400', '401', '403', '404', '413', '429', '500', '503', '504']) {
      assert.ok(operation.responses[status], `${id}: ${status}`);
    }
  }
});

test('QR path validation preserves UUID shape and ObjectId casing without introducing version constraints', () => {
  const session = new RegExp(contract.components.schemas.QRSessionId.pattern);
  assert.ok(session.test('ABCDEF12-1234-0000-FFFF-123456ABCDEF'));
  assert.equal(session.test('invalid'), false);
  const objectId = new RegExp(contract.components.schemas.QRObjectId.pattern);
  assert.ok(objectId.test('ABCDEF123456ABCDEF123456'));
  assert.equal(objectId.test('a'.repeat(23)), false);
});
