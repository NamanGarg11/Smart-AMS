import mongoose from '../config/mongoose.js';

// Token-free lifecycle evidence deliberately outlives QR payload TTL cleanup.
const schema = new mongoose.Schema({
  _id: String,
  lectureId: { type: mongoose.Schema.Types.ObjectId, ref: 'Lecture', required: true },
  teacherId: { type: mongoose.Schema.Types.ObjectId, required: true },
  protocol: String,
  keyId: String,
  startTime: Date,
  expiresAt: Date,
  endedAt: Date,
  stoppedAt: Date,
  endedReason: { type: String, enum: ['stopped', 'expired'] },
}, { timestamps: true });

export default mongoose.model('SessionEvidence', schema);
