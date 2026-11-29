import mongoose from '../config/mongoose.js';

const attendanceSchema = new mongoose.Schema({
  // Student Information
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Student ID is required']
  },
  
  studentName: {
    type: String,
    required: [true, 'Student name is required'],
    trim: true
  },
  
  studentEmployeeId: {
    type: String,
    required: [true, 'Student employee ID is required']
  },
  
  // Lecture Information
  lectureId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Lecture',
    required: [true, 'Lecture ID is required']
  },
  
  lectureName: {
    type: String,
    required: [true, 'Lecture name is required']
  },
  
  // Class Information
  class: {
    type: String,
    required: [true, 'Class is required']
  },
  
  section: {
    type: String,
    required: [true, 'Section is required']
  },
  
  // Teacher Information
  teacherId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Teacher ID is required']
  },
  
  teacherName: {
    type: String,
    required: [true, 'Teacher name is required']
  },
  
  // Attendance Details
  status: {
    type: String,
    enum: ['present', 'absent', 'late'],
    default: 'present'
  },
  
  markedAt: {
    type: Date,
    default: Date.now
  },
  // Additive metadata: historical rows remain readable without a backfill.
  acceptedAt: Date,
  writePreparedAt: Date,
  validationDelayMs: Number,
  source: { type: String, enum: ['QR_SCAN', 'TEACHER_OVERRIDE'] },
  revision: { type: Number, default: 0, min: 0 },
  lastCorrectedAt: Date,
  lastCorrectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  qrProtocol: { type: String, enum: ['legacy-uuid-v1', 'hmac-v1'] },
  qrKeyId: String,
  qrSlot: Number,
  
  markedBy: {
    type: String,
    default: 'QR_SCAN'
  },
  
  // Location/Device Info (optional)
  ipAddress: {
    type: String,
    default: null
  },
  
  userAgent: {
    type: String,
    default: null
  },
  
  // QR Session Info
  qrSessionId: {
    type: String,
    required() { return this.source !== 'TEACHER_OVERRIDE'; }
  }
  
}, {
  timestamps: true
});

attendanceSchema.pre('save', function() {
  if (!this.isNew || this.source !== 'QR_SCAN' || !this.acceptedAt) return;
  this.writePreparedAt = new Date();
  this.validationDelayMs = this.writePreparedAt.getTime() - this.acceptedAt.getTime();
  if (this.validationDelayMs < 0 || this.validationDelayMs > 2000) {
    throw Object.assign(new Error('QR validation expired before insert'), { code: 'QR_VALIDATION_STALE' });
  }
});

// Compound indexes for efficient queries
attendanceSchema.index({ studentId: 1, lectureId: 1 }, { unique: true });
attendanceSchema.index({ class: 1, section: 1, markedAt: 1 });
attendanceSchema.index({ teacherId: 1, markedAt: 1 });

export default mongoose.model('Attendance', attendanceSchema);
