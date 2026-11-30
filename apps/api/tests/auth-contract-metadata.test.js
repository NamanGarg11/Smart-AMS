import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contract } from '../scripts/planner-contract.js';
import { configureSessions } from '../src/utils/browserSessions.js';

const contextAlternatives = [{ productionSession: [] }, { developmentSession: [] }];

test('only CSRF bootstrap permits requests without an environment session cookie', () => {
  let operations = 0;
  for (const [path, item] of Object.entries(contract.paths)) {
    if (!path.startsWith('/api/auth/')) continue;
    for (const operation of Object.values(item)) {
      operations++;
      assert.deepEqual(operation.security, operation.operationId === 'getAuthCsrf'
        ? [{}, ...contextAlternatives] : contextAlternatives, operation.operationId);
    }
  }
  assert.equal(operations, 8);
});

test('cookie security alternatives match the production and development session configuration', () => {
  const origin = 'https://attendance.example.com';
  for (const [scheme, env] of [['productionSession', { NODE_ENV: 'production', APP_ORIGIN: origin }],
    ['developmentSession', { NODE_ENV: 'development' }]]) {
    const configured = configureSessions(env, [origin]);
    assert.deepEqual({ type: contract.components.securitySchemes[scheme].type,
      in: contract.components.securitySchemes[scheme].in,
      name: contract.components.securitySchemes[scheme].name },
    { type: 'apiKey', in: 'cookie', name: configured.cookieName });
  }
});
