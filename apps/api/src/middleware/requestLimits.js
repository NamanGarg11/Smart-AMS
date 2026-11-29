import { createHash } from 'node:crypto';
import RequestCounter from '../models/RequestCounter.js';

// Per-account quotas preserve independent admission for students sharing a
// campus IP. Fixed windows allow a boundary burst; capacity testing remains open.
const minute = 60000;
export async function limitAuthenticatedRequest(req, res) {
  const path = req.originalUrl.split('?')[0].toLowerCase().replace(/\/+$/, '');
  // Security actions stay available even when other quotas are exhausted.
  if ((req.method === 'POST' && ['/api/auth/logout', '/api/auth/logout-all'].includes(path)) ||
      (req.method === 'DELETE' && req.route?.path === '/sessions/:sessionId' &&
        /^\/api\/auth$/i.test(req.baseUrl) && /^[0-9a-f-]{36}$/i.test(req.params.sessionId))) return true;
  const scan = path === '/api/attendance/mark' && req.method === 'POST';
  const qr = path.startsWith('/api/qr/') && !path.startsWith('/api/qr/stop/');
  const read = ['GET', 'HEAD'].includes(req.method);
  const group = scan ? 'scan' : qr ? 'qr' : read ? 'read' : 'write';
  const limit = { scan: 30, qr: 60, read: 180, write: 60 }[group];
  const now = Date.now();
  const bucket = Math.floor(now / minute);
  const expiresAt = new Date((bucket + 1) * minute);
  const id = createHash('sha256').update(JSON.stringify(['api-v1', req.user.id, group, bucket])).digest('hex');
  try {
    let row;
    try {
      row = await RequestCounter.findOneAndUpdate({ _id: id }, {
        $inc: { count: 1 }, $setOnInsert: { expiresAt },
      }, { upsert: true, new: true });
    } catch (error) {
      if (error.code !== 11000) throw error;
      row = await RequestCounter.findOneAndUpdate({ _id: id }, { $inc: { count: 1 } }, { new: true });
    }
    if (row && row.count <= limit) return true;
    if (!row) throw new Error('Request counter unavailable');
    res.set('Retry-After', String(Math.max(1, Math.ceil((expiresAt.getTime() - now) / 1000))))
      .status(429).json({ success: false, code: 'RATE_LIMITED', message: 'Too many requests. Wait before explicitly retrying' });
  } catch {
    console.error('Request admission unavailable', { requestId: req.id });
    res.set('Retry-After', '1').status(503).json({ success: false, message: 'Request service temporarily unavailable' });
  }
  return false;
}
