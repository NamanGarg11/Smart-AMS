import { admitRequest } from '../utils/requestQuota.js';

// Per-account quotas preserve independent admission for students sharing a
// campus IP. Fixed windows allow a boundary burst; capacity testing remains open.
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
  return admitRequest(req, res, ['api-v1', req.user.id, group], limit);
}
