import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { configureSessions, protectCsrf } from './utils/browserSessions.js';
import authRoutes from './routes/auth.js';
import lectureRoutes from './routes/lecture.js';
import attendanceRoutes from './routes/attendance.js';
import qrRoutes from './routes/qr.js';
import { requestBudget } from './utils/requestBudget.js';
import { sendServerFailure } from './utils/errors.js';
import { configureFeatures } from './config/features.js';
import { createWorkAdmission, trackWork } from './middleware/workAdmission.js';

export function createApp(env = process.env) {
  const app = express();
  const budgetMs = env.API_REQUEST_TIMEOUT_MS === undefined ? 8000 : Number(env.API_REQUEST_TIMEOUT_MS);
  if (!Number.isInteger(budgetMs) || budgetMs < 100 || budgetMs > 8000) {
    throw new Error('API_REQUEST_TIMEOUT_MS must be an integer between 100 and 8000');
  }
  app.locals.features = configureFeatures(env);
  const admitWork = createWorkAdmission(env);
  app.use((req, res, next) => {
    req.id = randomUUID();
    res.set({
      'X-Request-ID': req.id,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
      'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    });
    next();
  });
  app.locals.draining = false;
  const origins = (env.CORS_ORIGINS ?? env.APP_ORIGIN ?? (env.NODE_ENV === 'production' ? '' :
    'http://localhost:3000,http://127.0.0.1:3000')).split(',').map(value => value.trim()).filter(Boolean);
  if (!origins.length) throw new Error('CORS_ORIGINS must list allowed frontend origins');
  for (const origin of origins) {
    let parsed;
    try { parsed = new URL(origin); } catch { /* rejected below */ }
    if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin) {
      throw new Error('CORS_ORIGINS must contain exact http(s) origins without paths or credentials');
    }
  }
  const proxies = (env.TRUST_PROXY || '').split(',').map(value => value.trim()).filter(Boolean);
  app.locals.auth = configureSessions(env, origins);
  if (env.NODE_ENV === 'production' && (origins.length !== 1 || origins[0] !== env.APP_ORIGIN)) {
    throw new Error('Production CORS_ORIGINS must contain only APP_ORIGIN');
  }
  if (proxies.some(value => ['true', '*'].includes(value) || /^\d+$/.test(value) || /\/0$/.test(value))) {
    throw new Error('TRUST_PROXY must list specific trusted proxy addresses, CIDRs or Express subnet names');
  }
  try { app.set('trust proxy', proxies.length ? proxies : false); }
  catch { throw new Error('Invalid TRUST_PROXY address or subnet'); }
  app.use(cors({
    origin(origin, callback) {
      if (!origin || origins.includes(origin)) return callback(null, true);
      const error = new Error('Origin is not allowed');
      error.status = 403;
      callback(error);
    },
    credentials: true,
  }));
  const isReady = () => !app.locals.draining && mongoose.connection.readyState === 1;
  app.get('/health/live', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ status: 'alive' });
  });
  app.get('/health/ready', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!isReady()) return res.set('Retry-After', '1').status(503).json({ status: 'not_ready' });
    res.json({ status: 'ready' });
  });
  // Reject new work before parsing bodies or allowing Mongoose to buffer queries.
  app.use('/api', (req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    if (isReady()) return next();
    res.set({ 'Cache-Control': 'no-store', 'Retry-After': '1' })
      .status(503).json({ success: false, message: 'Service temporarily unavailable' });
  });
  app.use('/api', admitWork);
  app.use('/api', requestBudget(budgetMs));
  app.use('/api', trackWork(protectCsrf));
  app.use(express.json({ limit: '64kb' }));
  app.use(express.urlencoded({ extended: true, limit: '64kb' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/lectures', lectureRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/qr', qrRoutes);
  app.get('/', (req, res) => res.json({
    message: 'Smart Attendance System API', version: '1.0.0', status: 'Server running successfully!',
    endpoints: { auth: '/api/auth', lectures: '/api/lectures', attendance: '/api/attendance', qr: '/api/qr' },
  }));
  app.use((req, res) => res.status(404).json({ success: false, message: 'Route not found',
    path: req.originalUrl, method: req.method, timestamp: new Date().toISOString() }));
  app.use((error, req, res, next) => {
    if (res.writableEnded || res.destroyed) return;
    if (res.headersSent) return res.destroy();
    if (error.status === 403) return res.status(403).json({ success: false, message: 'Origin is not allowed' });
    if (error.type === 'entity.too.large') return res.status(413).json({ success: false, message: 'Request body is too large' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ success: false, message: 'Invalid JSON body' });
    sendServerFailure(req, res, 'Unhandled request failed', error, 'Internal server error');
  });
  return app;
}
