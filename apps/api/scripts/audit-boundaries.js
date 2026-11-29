import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boundaryReview } from '../src/utils/attendanceBoundary.js';

export async function auditBoundaries(db) {
  const result = { inspected: 0, needsReview: 0, unavailable: 0, clear: 0 };
  const cursor = db.collection('attendances').aggregate([
    { $match: { qrSessionId: { $type: 'string' } } },
    { $project: { acceptedAt: 1, createdAt: 1, writePreparedAt: 1, qrSessionId: 1 } },
    { $lookup: { from: 'sessionevidences', localField: 'qrSessionId', foreignField: '_id', as: 'evidence' } },
  ]);
  for await (const row of cursor) {
    result.inspected++;
    const status = boundaryReview(row, row.evidence[0]);
    result[status === 'needs_review' ? 'needsReview' : status]++;
  }
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  dotenv.config({ quiet: true });
  let client;
  try {
    if (!process.env.MONGODB_URI) throw new Error('Missing database URI');
    client = new mongoose.mongo.MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    const result = await auditBoundaries(client.db());
    console.log(JSON.stringify(result));
    if (result.needsReview || result.unavailable) process.exitCode = 2;
  } catch (error) {
    console.error(JSON.stringify({ error: 'Boundary audit failed', code: String(error.code || error.name) }));
    process.exitCode = 1;
  } finally { if (client) await client.close(); }
}
