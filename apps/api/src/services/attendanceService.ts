import type { HydratedDocument } from 'mongoose';
import type { StudentActor, AttendanceRecord, LectureDocument } from '../types/internal.ts';
import { errorDetails } from '../types/internal.ts';
import { Attendance, Lecture } from '../models/index.js';
import { parseQRData, validateQRScan } from '../utils/qrGenerator.js';
import { isEligibleStudent } from '../utils/sessionLifecycle.js';

const statusError = (status: number, message: string) => Object.assign(new Error(message), { status, code: 'ATTENDANCE_REJECTED' });

export async function recordAttendance({ student, qrData, ipAddress, userAgent }: { student: StudentActor; qrData: unknown; ipAddress?: string | null; userAgent?: string | null }): Promise<{ attendance: HydratedDocument<AttendanceRecord>; lecture: LectureDocument; alreadyMarked: boolean }> {
  const studentId = student._id;
  if (student.role !== 'student') throw statusError(403, 'Only students can mark attendance');

  const scan = parseQRData(qrData);
  if (!scan) throw statusError(400, 'Invalid QR code format');

  // Parsed identifiers permit recovery of an existing own record, never a new acceptance.
  const lecture = await Lecture.findById(scan.lectureId);
  if (!lecture) throw statusError(404, 'Lecture not found');
  if (!isEligibleStudent(lecture, student)) throw statusError(403, 'You are not enrolled in this class/section');
  const key = { studentId, lectureId: lecture._id };
  const existing = await Attendance.findOne(key);
  if (existing) return { attendance: existing, lecture, alreadyMarked: true };

  let validation = await validateQRScan(qrData);
  if (validation.valid && Date.now() - validation.acceptedAt.getTime() > 2000) validation = await validateQRScan(qrData);
  if (!validation.valid) throw statusError(400, validation.message);
  const acceptedAt = validation.acceptedAt;
  let attendance;
  try {
    // The unique student/lecture index arbitrates concurrent retries. No shared scan writes.
    attendance = await Attendance.create({
      ...key, studentName: student.name, studentEmployeeId: student.employeeId,
      lectureName: lecture.lectureName, class: lecture.class, section: lecture.section,
      teacherId: lecture.teacherId, teacherName: lecture.teacherName,
      status: 'present', markedAt: acceptedAt, acceptedAt, markedBy: 'QR_SCAN',
      source: 'QR_SCAN', qrProtocol: validation.session.protocol, qrSessionId: validation.session.sessionId,
      qrKeyId: validation.session.keyId, qrSlot: validation.scan.slot,
      ipAddress, userAgent
    });
  } catch (error) {
    const details = errorDetails(error);
    const keyPattern = errorDetails(details.keyPattern);
    if (details.code !== 11000 || keyPattern.studentId !== 1 || keyPattern.lectureId !== 1) throw error;
    const winner = await Attendance.findOne(key);
    if (!winner) throw error;
    return { attendance: winner, lecture, alreadyMarked: true };
  }
  return { attendance, lecture, alreadyMarked: false };
}
