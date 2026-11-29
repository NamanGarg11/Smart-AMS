import mongoose from '../config/mongoose.js';

const qrSessionSchema = new mongoose.Schema({
  protocol: { type: String, enum: ['legacy-uuid-v1', 'hmac-v1'], default: 'legacy-uuid-v1' },
  keyId: String,
  teacherId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  stoppedAt: Date,
  // Session Information
  sessionId: {
    type: String,
    required: [true, 'Session ID is required'],
    unique: true
  },
  
  // Lecture Reference
  lectureId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Lecture',
    required: [true, 'Lecture ID is required']
  },
  
  // QR Data
  qrData: {
    type: String,
    required() { return this.protocol !== 'hmac-v1'; }
  },
  
  // Session Timing
  startTime: {
    type: Date,
    required: [true, 'Start time is required'],
    default: Date.now
  },
  
  endTime: {
    type: Date,
    required: [true, 'End time is required']
  },
  
  // Session Status
  isActive: {
    type: Boolean,
    default: true
  },
  
  // Current QR Token (changes every 6 seconds)
  currentToken: {
    type: String,
    required() { return this.protocol !== 'hmac-v1'; }
  },
  
  tokenGeneratedAt: {
    type: Date,
    default: Date.now
  },
  
  // Security
  maxScans: {
    type: Number,
    default: 1 // Each student can scan only once
  },
  
  scannedBy: [{
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    scannedAt: {
      type: Date,
      default: Date.now
    }
  }]
  
}, {
  timestamps: true
});

// Index for efficient queries
qrSessionSchema.index({ lectureId: 1 });
qrSessionSchema.index({ lectureId: 1 }, { name: 'qr_one_active_lecture', unique: true, partialFilterExpression: { isActive: true } });

// Auto-delete expired sessions after 2 hours
qrSessionSchema.index({ endTime: 1 }, { expireAfterSeconds: 7200 });

export default mongoose.model('QRSession', qrSessionSchema);
