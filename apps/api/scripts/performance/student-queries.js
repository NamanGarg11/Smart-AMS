import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { studentLectureQuery } from '../../src/utils/studentLectureQuery.js';
import { DATABASE_MAX_TIME_MS } from '../../src/config/database.js';
import { percentiles } from './load.js';

export function summarizePlan(plan) {
  const cursor = plan.stages?.find(stage => stage.$cursor)?.$cursor || plan;
  const stats = cursor.executionStats || {};
  const stages = new Set(), indexes = new Set();
  const sort = { usedDisk: false, spills: 0, spilledBytes: 0 };
  const visit = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (typeof node.stage === 'string' && /^[A-Z][A-Z0-9_]*$/.test(node.stage)) stages.add(node.stage);
    if (typeof node.indexName === 'string') indexes.add(node.indexName);
    sort.usedDisk ||= node.usedDisk === true;
    for (const key of ['spills', 'spilledBytes']) if (Number.isFinite(node[key])) sort[key] = Math.max(sort[key], node[key]);
    // Visit plan edges only. Filters/documents can contain arbitrary field names.
    for (const key of ['queryPlan', 'inputStage', 'inputStages', 'children', 'child',
      'outerStage', 'innerStage', 'thenStage', 'elseStage', 'leftChild', 'rightChild',
      'branches', 'shards', 'winningPlan', 'executionStages']) visit(node[key]);
  };
  visit(cursor.queryPlanner?.winningPlan);
  visit(stats.executionStages);
  return { stages: [...stages].sort(), indexes: [...indexes].sort(), returned: stats.nReturned ?? null,
    keysExamined: stats.totalKeysExamined ?? null, docsExamined: stats.totalDocsExamined ?? null,
    executionTimeMs: stats.executionTimeMillis ?? null, sort };
}

// Called only by the owned harness, before QR starts and outside all timed bursts.
// Native wall times exclude auth/hydration/DTO work; HTTP includes the real endpoint.
export async function diagnoseStudentQueries({ db, student, session, http, date, signal }) {
  const collection = db.collection('lectures'), scopes = {};
  const check = () => { if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { code: 'SEED_CANCELLED' }); };
  for (const [name, query] of [['default', {}], ['date', { date }]]) {
    check();
    const { filter, sort, limit, skip } = studentLectureQuery(student, query);
    const page = branch => collection.find(branch, { maxTimeMS: DATABASE_MAX_TIME_MS }).sort(sort).skip(skip).limit(limit);
    const probes = {};
    for (const [branch, match] of [['endpoint', filter], ...filter.$or.map((part, n) =>
      [n ? 'legacy' : 'frozen', { ...filter, $or: [part] }])]) {
      check();
      const beginPage = performance.now();
      const rows = await page(match).toArray();
      const pageWallMs = performance.now() - beginPage;
      const beginCount = performance.now();
      const total = await collection.countDocuments(match, { maxTimeMS: DATABASE_MAX_TIME_MS });
      const countWallMs = performance.now() - beginCount;
      // This is the Node driver's countDocuments pipeline, including its group.
      const countPlan = await collection.aggregate([{ $match: match }, { $group: { _id: 1, n: { $sum: 1 } } }],
        { maxTimeMS: DATABASE_MAX_TIME_MS }).explain('executionStats');
      probes[branch] = { rows: rows.length, total, nativePageWallMs: pageWallMs, nativeCountWallMs: countWallMs,
        page: summarizePlan(await page(match).explain('executionStats')), count: summarizePlan(countPlan) };
    }
    const times = [], digests = new Set();
    let returned, total;
    for (let sample = 0; sample < 6; sample++) {
      check();
      const response = await http('/api/lectures/student' + (name === 'date' ? '?date=' + date : ''), { session });
      if (response.status !== 200 || !response.body?.success) throw Object.assign(new Error('Diagnostic HTTP failed'), { code: 'STUDENT_QUERY_HTTP_FAILED' });
      times.push(response.ms);
      const data = response.body.data;
      returned = data.lectures.length; total = data.pagination.total;
      // Full DTO hash includes ordered IDs/counts, never their source values.
      digests.add(createHash('sha256').update(JSON.stringify(data)).digest('hex'));
    }
    if (digests.size !== 1) throw Object.assign(new Error('Unstable diagnostic identity'), { code: 'STUDENT_QUERY_IDENTITY_CHANGED' });
    scopes[name] = { probes, http: { samples: times.length, wallMs: times, latencyMs: percentiles(times), returned, total,
      dtoOrderDigest: [...digests][0] } };
  }
  return { phase: 'before-qr-and-timed-load', lectureIndexes: (await collection.indexes()).map(index => index.name).sort(),
    cacheState: 'warm after fixture seed/audits; sequential native probes then HTTP; no cache reset',
    nativeTiming: 'sequential page and count wall times, excluding Mongoose hydration/auth/DTO; endpoint runs page/count concurrently',
    httpTiming: 'real authenticated endpoint, alternating owned API processes; six sequential samples per scope', scopes };
}
