import type { Schema, ResourceId, Features, AttendanceRecord, AuditSnapshot, NativeCorrectedAttendance } from '../types/internal.ts';
import { attendanceOverridesEnabled } from '../config/features.js';
import { Attendance, Lecture } from '../models/index.js';
import AttendanceAudit from '../models/AttendanceAudit.js';
import { runTransaction } from '../utils/transactions.js';

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const snapshot = (row: AttendanceRecord | null): AuditSnapshot | null => row ? { status: row.status, revision: row.revision || 0, markedBy: row.markedBy, markedAt: row.markedAt } : null;

function input(body: Schema['AttendanceCorrectionInput']): Schema['AttendanceCorrectionInput'] {
  if (!body || Array.isArray(body) || typeof body !== 'object' ||
      Object.keys(body).some(key => !['status', 'reason', 'expectedRevision'].includes(key)) ||
      !['present', 'absent', 'late'].includes(body.status) || typeof body.reason !== 'string' ||
      body.reason.trim().length < 3 || body.reason.trim().length > 1000 ||
      !(body.expectedRevision === null || (Number.isSafeInteger(body.expectedRevision) && body.expectedRevision >= 0))) {
    throw fail(400, 'Provide a status, a reason of 3–1000 characters and the reviewed record revision');
  }
  return { ...body, reason: body.reason.trim() };
}

export async function correctAttendance({ actorId, lectureId, studentId, submittedBody, requestId, features }: { actorId: ResourceId; lectureId: ResourceId; studentId: ResourceId; submittedBody: Schema['AttendanceCorrectionInput']; requestId: string; features: Features }): Promise<NativeCorrectedAttendance> {
  const { status, reason, expectedRevision } = input(submittedBody);
  return runTransaction(Attendance.db, async session => {
    const lecture = await Lecture.findById(lectureId).session(session);
    if (!lecture) throw fail(404, 'Lecture not found');
    if (!lecture.teacherId.equals(actorId)) throw fail(403, 'Access denied');
    if (lecture.deletedAt || !['active', 'completed'].includes(lecture.status) || !lecture.rosterFrozenAt) {
      throw fail(409, 'This lecture has no editable frozen roster');
    }
    if (!attendanceOverridesEnabled(features, lecture)) throw fail(404, 'Attendance corrections are not enabled');
    const student = lecture.roster!.find(student => student.studentId.equals(studentId));
    if (!student) throw fail(403, 'Student is not in this lecture\'s eligible roster');
    const key = { lectureId: lecture._id, studentId: student.studentId };
    const existing = await Attendance.findOne(key).session(session);
    if (existing ? expectedRevision !== (existing.revision || 0) : expectedRevision !== null) {
      throw fail(409, 'Attendance changed. Reload and review the current record before saving');
    }
    // Serialize rare teacher corrections with lecture deletion/lifecycle changes.
    const locked = await Lecture.updateOne({ _id: lecture._id, teacherId: actorId,
      deletedAt: null, status: { $in: ['active', 'completed'] } }, { $inc: { attendanceRevision: 1 } }, { session });
    if (!locked.matchedCount) throw fail(409, 'Lecture changed. Reload before saving');
    const before = snapshot(existing);
    const now = new Date();
    let corrected;
    if (existing) {
      corrected = await Attendance.findOneAndUpdate({ _id: existing._id,
        $or: [{ revision: expectedRevision }, ...(expectedRevision === 0 ? [{ revision: { $exists: false } }] : [])] },
      { $set: { status, markedBy: 'TEACHER_OVERRIDE', lastCorrectedAt: now, lastCorrectedBy: actorId },
        $inc: { revision: 1 } }, { new: true, runValidators: true, session });
      if (!corrected) throw fail(409, 'Attendance changed. Reload before saving');
    } else {
      [corrected] = await Attendance.create([{ ...key, studentName: student.name, studentEmployeeId: student.employeeId,
        lectureName: lecture.lectureName, class: lecture.class, section: lecture.section,
        teacherId: lecture.teacherId, teacherName: lecture.teacherName,
        status, source: 'TEACHER_OVERRIDE', markedBy: 'TEACHER_OVERRIDE', markedAt: now,
        revision: 1, lastCorrectedAt: now, lastCorrectedBy: actorId }], { session });
    }
    await AttendanceAudit.create([{ attendanceId: corrected._id, ...key, actorId,
      reason, requestId, before, after: snapshot(corrected), createdAt: now }], { session });
    // Both successful writes above set status/correction time and establish the
    // incremented revision. These assertions describe that write postcondition.
    return { id: corrected._id, status: corrected.status!, source: corrected.source,
      revision: corrected.revision!, lastCorrectedAt: corrected.lastCorrectedAt! };
  });
}
