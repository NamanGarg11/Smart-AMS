import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizePlan } from '../scripts/performance/student-queries.js';

test('plan summaries retain winning execution metrics without query literals or documents', () => {
  const summary = summarizePlan({ queryPlanner: { winningPlan: { stage: 'SORT',
    filter: { secret: 'private@example.com' }, inputStage: { stage: 'IXSCAN', indexName: 'class_1_section_1_date_1' } },
  rejectedPlans: [{ stage: 'COLLSCAN' }] }, executionStats: { nReturned: 10, totalKeysExamined: 100,
    totalDocsExamined: 99, executionTimeMillis: 12, executionStages: { stage: 'SORT', spills: 2,
      usedDisk: true, spilledBytes: 123, document: { _id: 'abcdef0123456789abcdef01',
        stage: 'LEAK', indexName: 'private@example.com' } } },
  command: { filter: { secret: 'do not emit' } } });
  assert.deepEqual(summary, { stages: ['IXSCAN', 'SORT'], indexes: ['class_1_section_1_date_1'],
    returned: 10, keysExamined: 100, docsExamined: 99, executionTimeMs: 12,
    sort: { usedDisk: true, spills: 2, spilledBytes: 123 } });
  assert.equal(JSON.stringify(summary).includes('private'), false);
  assert.equal(JSON.stringify(summary).includes('abcdef'), false);
  assert.equal(JSON.stringify(summary).includes('COLLSCAN'), false);
});
