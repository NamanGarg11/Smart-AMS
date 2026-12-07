import mongoose from '../config/mongoose.js';

const schema = new mongoose.Schema({
  _id: String, // SHA-256 of the random 256-bit invitation; never the raw token.
  email: { type: String, required: true },
  employeeId: { type: String, required: true },
  department: { type: String, required: true },
  issuerIdentity: { type: String, required: true },
  createdAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  consumedAt: Date,
  consumedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { versionKey: false, autoCreate: false });

// The primary-key lookup needs no extra index. Expiry rejects acceptance; it
// does not erase issuer/consumption audit records or define legal retention.
export default mongoose.model('TeacherInvitation', schema);
