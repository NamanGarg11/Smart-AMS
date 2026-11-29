import { createHash } from 'node:crypto';
import RequestCounter from '../models/RequestCounter.js';

// Shared fixed windows use the configured Mongoose request budget. Hashes keep
// account, context and IP identities out of persisted counter fields.
const minute = 60000;
export async function admitRequest(req, res, identity, limit) {
  const now = Date.now();
  const bucket = Math.floor(now / minute);
  const expiresAt = new Date((bucket + 1) * minute);
  const id = createHash('sha256').update(JSON.stringify([...identity, bucket])).digest('hex');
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
