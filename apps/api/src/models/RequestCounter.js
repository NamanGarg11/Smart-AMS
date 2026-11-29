import mongoose from '../config/mongoose.js';

const schema = new mongoose.Schema({ _id: String, count: Number, expiresAt: Date }, {
  versionKey: false, autoCreate: false,
});
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'request_counter_ttl' });
export default mongoose.model('RequestCounter', schema);
