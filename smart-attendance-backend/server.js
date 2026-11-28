import 'dotenv/config';
import connectDB from './config/database.js';
import { createApp } from './app.js';
import mongoose from 'mongoose';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readQRKeys } from './utils/qrProtocol.js';

let server;
try {
  const app = createApp();
  if (process.env.NODE_ENV === 'production' || process.env.QR_ACTIVE_KEY_ID) readQRKeys();
  await connectDB();
  server = createServer(app);
  server.headersTimeout = 15000;
  server.requestTimeout = 30000;

  const shutdown = signal => {
    if (app.locals.draining) return;
    app.locals.draining = true;
    console.log(`Received ${signal}; draining HTTP requests`);
    const deadline = setTimeout(() => {
      console.error('Shutdown deadline exceeded');
      server.closeAllConnections();
      process.exit(1);
    }, 30000);
    deadline.unref();
    // close() stops new connections and waits for admitted requests before DB close.
    server.close(async error => {
      try {
        await mongoose.disconnect();
        process.exitCode = error ? 1 : 0;
      } catch {
        console.error('Database disconnect failed');
        process.exitCode = 1;
      } finally { clearTimeout(deadline); }
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  server.listen(process.env.PORT || 5000);
  await once(server, 'listening');
  console.log(`Server listening on port ${server.address().port}`);
} catch (error) {
  console.error('Server startup failed', { code: error.code || error.name });
  if (server) server.closeAllConnections();
  await mongoose.disconnect();
  process.exitCode = 1;
}
