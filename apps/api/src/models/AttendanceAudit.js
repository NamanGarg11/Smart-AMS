import mongoose from '../config/mongoose.js';

const snapshot = new mongoose.Schema({ status: { type: String, enum: ['present', 'absent', 'late'], required: true },
  revision: { type: Number, required: true }, markedBy: String, markedAt: Date }, { _id: false });
const schema = new mongoose.Schema({
  attendanceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  lectureId: { type: mongoose.Schema.Types.ObjectId, required: true },
  studentId: { type: mongoose.Schema.Types.ObjectId, required: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, required: true },
  reason: { type: String, trim: true, required: true, minlength: 3, maxlength: 1000 },
  requestId: { type: String, required: true },
  before: { type: snapshot, default: null },
  after: { type: snapshot, required: true },
  createdAt: { type: Date, default: Date.now },
}, { versionKey: false, strict: 'throw' });
schema.index({ lectureId: 1, studentId: 1, createdAt: -1, _id: -1 }, { name: 'attendance_audit_history' });
// The application only inserts/reads audits. Database roles must likewise forbid audit updates/deletes.
export default mongoose.model('AttendanceAudit', schema);
