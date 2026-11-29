import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../src/config/database.js';
import { reconcileExpiredSessions } from '../src/utils/sessionLifecycle.js';

try {
  await connectDB();
  console.log(JSON.stringify({ reconciledSessions: await reconcileExpiredSessions(100) }));
} catch (error) {
  console.error(JSON.stringify({ error: 'Session reconciliation failed', code: String(error.code || error.name) }));
  process.exitCode = 1;
} finally { await mongoose.disconnect(); }
