import type { components } from '../../../../packages/contracts/src/api.d.ts';

type AttendanceMarkRecord = components['schemas']['AttendanceMarkRecord'];
type ObjectIdKey = '_id' | 'studentId' | 'lectureId' | 'teacherId';
type DateKey = 'markedAt' | 'acceptedAt' | 'lastCorrectedAt' | 'createdAt' | 'updatedAt';
// Trusted hydrated Attendance values stay private; only database adapters differ from the wire DTO.
type NativeAttendanceMark = Omit<AttendanceMarkRecord, ObjectIdKey | DateKey> &
  { [K in ObjectIdKey]: { toString(): string } } & { [K in DateKey]?: Date | null };

const timestamp = (value: Date | null | undefined) => value == null ? value : value.toJSON();

export function serializeAttendanceMark(row: NativeAttendanceMark): AttendanceMarkRecord {
  return {
    _id: row._id.toString(), studentId: row.studentId.toString(),
    studentName: row.studentName, studentEmployeeId: row.studentEmployeeId,
    lectureId: row.lectureId.toString(), lectureName: row.lectureName,
    class: row.class, section: row.section,
    teacherId: row.teacherId.toString(), teacherName: row.teacherName,
    status: row.status, markedAt: timestamp(row.markedAt), acceptedAt: timestamp(row.acceptedAt),
    source: row.source, revision: row.revision, lastCorrectedAt: timestamp(row.lastCorrectedAt),
    markedBy: row.markedBy, createdAt: timestamp(row.createdAt), updatedAt: timestamp(row.updatedAt),
  };
}
