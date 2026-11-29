import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { createApp } from '../../src/app.js';
import { User } from '../../src/models/index.js';
import { migrateIndexes } from '../../scripts/migrate-indexes.js';
import connectDB from '../../src/config/database.js';

// Only the browser harness invokes this file: disposable database, no .env or live URI.
const replica = await MongoMemoryReplSet.create({
  binary: { version: '8.2.6', downloadDir: '/tmp/sih-mongodb-binaries' },
  // Playwright signals the server process group. Let this fixture own Mongo's
  // shutdown so it can disconnect before stopping its disposable replica set.
  replSet: { count: 1, storageEngine: 'wiredTiger', spawn: { detached: true } },
});
await connectDB(replica.getUri());
await User.create({ name: 'Live Fixture Student', email: 'student-live@example.com', employeeId: 'LIVE01',
  password: 'SyntheticPassword1', role: 'student', department: 'Science', class: 'BSc', section: 'A' });
const migration = await migrateIndexes(mongoose.connection.db, { apply: true });
if (!migration.applied) throw new Error('Disposable browser fixture migration was blocked');
const server = createApp({ NODE_ENV: 'test', APP_ORIGIN: 'http://127.0.0.1:3100',
  CORS_ORIGINS: 'http://127.0.0.1:3100' }).listen(3101, '127.0.0.1');
let closing = false;
const close = () => {
  if (closing) return;
  closing = true;
  server.close(async () => { await mongoose.disconnect(); await replica.stop(); });
};
process.on('SIGTERM', close); process.on('SIGINT', close);
