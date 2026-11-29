import mongoose from '../config/mongoose.js';

const schema = new mongoose.Schema({ _id: String, count: Number, expiresAt: Date }, { versionKey: false });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'auth_attempt_ttl' });
export default mongoose.model('AuthAttempt', schema);
