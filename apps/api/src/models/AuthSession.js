import mongoose from '../config/mongoose.js';

const schema = new mongoose.Schema({
  _id: String, // SHA-256 of the 256-bit random cookie; raw cookie is never stored.
  publicId: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  sessionVersion: { type: Number, default: 0 },
  credentialTag: String,
  createdAt: { type: Date, required: true },
  lastSeenAt: { type: Date, required: true },
  idleExpiresAt: { type: Date, required: true },
  absoluteExpiresAt: { type: Date, required: true },
  revokedAt: Date,
}, { versionKey: false });
schema.index({ userId: 1, revokedAt: 1, absoluteExpiresAt: 1 }, { name: 'own_active_sessions' });
schema.index({ absoluteExpiresAt: 1 }, { expireAfterSeconds: 0, name: 'session_absolute_ttl' });
export default mongoose.model('AuthSession', schema);
