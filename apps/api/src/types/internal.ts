import type { HydratedDocument, Types } from 'mongoose';
import type { components } from '../../../../packages/contracts/src/api.d.ts';

export type Schema = components['schemas'];
export type ResourceId = string | Types.ObjectId;
export type QueryInput = Record<string, unknown>;
export type Pagination = Schema['LecturePagination'];
export type AttendanceStatus = 'present' | 'absent' | 'late';
export type Source = 'QR_SCAN' | 'TEACHER_OVERRIDE';
export type Role = 'teacher' | 'student';
export type Features = {
  attendanceOverrides?: boolean;
  teacherInvites?: boolean;
  attendanceOverrideCohorts?: { class: string; section: string }[] | null;
  attendanceOverrideLectureIds?: string[] | null;
};
export const errorDetails = (error: unknown): Record<string, unknown> =>
  error && typeof error === 'object' ? error as Record<string, unknown> : {};

export interface UserRecord {
  _id: Types.ObjectId;
  name: string;
  email: string;
  employeeId: string;
  password: string;
  role: Role;
  department: string;
  class?: string;
  section?: string;
  isActive: boolean;
  sessionVersion?: number | null;
  lastLoginAt?: Date | null;
  profileImage?: string | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}
export type Actor = Pick<UserRecord, '_id' | 'name' | 'employeeId' | 'role' | 'department' | 'class' | 'section'>;
export type StudentActor = Actor & { role: 'student' };
export interface RosterIdentity {
  studentId: Types.ObjectId;
  name?: string | null;
  employeeId?: string | null;
  email?: string | null;
}
export interface LectureRecord {
  _id: Types.ObjectId;
  lectureNumber: string;
  lectureName: string;
  subject: string;
  class: string;
  section: string;
  department: string;
  teacherId: Types.ObjectId;
  teacherName: string;
  date: Date;
  identityDay?: string;
  startTime: string;
  endTime: string;
  status: 'scheduled' | 'active' | 'completed' | 'cancelled';
  roster?: RosterIdentity[] | null;
  rosterFrozenAt?: Date | null;
  deletedAt?: Date | null;
  activeQrSessionId?: string | null;
  qrSessionActive: boolean;
  qrSessionStartTime?: Date | null;
  qrSessionEndTime?: Date | null;
  totalStudents?: number | null;
  presentStudents?: number | null;
  absentStudents?: number | null;
  attendanceRevision?: number | null;
  __v?: number | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}
export interface AttendanceRecord {
  _id: Types.ObjectId;
  studentId: Types.ObjectId;
  studentName: string;
  studentEmployeeId: string;
  lectureId: Types.ObjectId;
  lectureName: string;
  class: string;
  section: string;
  teacherId: Types.ObjectId;
  teacherName: string;
  status?: AttendanceStatus | null;
  markedAt?: Date | null;
  markedBy?: string | null;
  acceptedAt?: Date | null;
  writePreparedAt?: Date | null;
  validationDelayMs?: number | null;
  source?: Source | null;
  revision?: number | null;
  lastCorrectedAt?: Date | null;
  lastCorrectedBy?: Types.ObjectId | null;
  qrProtocol?: 'legacy-uuid-v1' | 'hmac-v1';
  qrSessionId?: string;
  qrKeyId?: string;
  qrSlot?: number;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}
// Lecture.create applies these existing schema defaults and timestamps. Reads
// retain LectureRecord's optional/null legacy metadata instead of inventing it.
export type CreatedLectureRecord = LectureRecord & {
  qrSessionStartTime: Date | null; qrSessionEndTime: Date | null;
  totalStudents: number; presentStudents: number; absentStudents: number; attendanceRevision: number;
  __v: number; createdAt: Date; updatedAt: Date;
};
export type LectureCreateInput = Pick<LectureRecord, 'lectureNumber' | 'lectureName' | 'subject' | 'class' | 'section' |
  'department' | 'teacherId' | 'teacherName' | 'date' | 'startTime' | 'endTime' | 'status'>;
export interface AuthSessionRecord {
  _id: string;
  publicId: string;
  userId: Types.ObjectId | null;
  sessionVersion: number;
  credentialTag?: string;
  createdAt: Date;
  lastSeenAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  revokedAt?: Date | null;
}
export type BrowserSession = { token: string; record: AuthSessionRecord };
export type IssuedSession = BrowserSession & { csrfToken: string };
export interface InvitationRecord {
  _id: string;
  email: string;
  employeeId: string;
  department: string;
  issuerIdentity: string;
  createdAt: Date;
  expiresAt: Date;
  consumedAt?: Date | null;
  consumedBy?: Types.ObjectId | null;
}
export interface QRRecord {
  _id: Types.ObjectId;
  sessionId: string;
  lectureId: Types.ObjectId;
  teacherId?: Types.ObjectId;
  protocol: 'legacy-uuid-v1' | 'hmac-v1';
  keyId?: string;
  startTime: Date;
  endTime: Date;
  stoppedAt?: Date | null;
  isActive: boolean;
  qrData?: string;
  currentToken?: string;
  tokenGeneratedAt?: Date;
}
export interface EvidenceRecord {
  _id: string;
  lectureId: Types.ObjectId;
  teacherId: Types.ObjectId;
  protocol?: string;
  keyId?: string;
  startTime?: Date | null;
  expiresAt?: Date | null;
  endedAt?: Date | null;
  stoppedAt?: Date | null;
  endedReason?: 'stopped' | 'expired';
}
export type AuditSnapshot = { status?: AttendanceStatus | null; revision: number; markedBy?: string | null; markedAt?: Date | null };
export interface AuditRecord {
  _id: Types.ObjectId;
  attendanceId: Types.ObjectId;
  lectureId: Types.ObjectId;
  studentId: Types.ObjectId;
  actorId: Types.ObjectId;
  reason: string;
  requestId: string;
  before?: AuditSnapshot | null;
  after: AuditSnapshot;
  createdAt?: Date | null;
}

// Keep optional/null metadata from the canonical DTO while replacing native
// database identity and timestamp fields before Express JSON serialization.
export type NativeFields<T, IdKeys extends keyof T, DateKeys extends keyof T> = {
  [K in keyof T]: K extends IdKeys ? Exclude<T[K], string> | Types.ObjectId :
    K extends DateKeys ? Exclude<T[K], string> | Date : T[K]
};
export type NativeLecture = NativeFields<Schema['Lecture'], '_id' | 'teacherId',
  'date' | 'qrSessionStartTime' | 'qrSessionEndTime' | 'rosterFrozenAt' | 'deletedAt' | 'createdAt' | 'updatedAt'>;
export type NativeCreatedLecture = NativeFields<Schema['CreatedLecture'], '_id' | 'teacherId',
  'date' | 'qrSessionStartTime' | 'qrSessionEndTime' | 'rosterFrozenAt' | 'deletedAt' | 'createdAt' | 'updatedAt'>;
export type NativeQRDisplay = NativeFields<Schema['QRDisplayData'], never, 'endTime' | 'tokenGeneratedAt'>;
export type NativeQRStart = NativeQRDisplay & { startTime: Date; duration: 60000; refreshInterval: 6000; reused: boolean };
export type NativeCorrectedAttendance = NativeFields<Schema['CorrectedAttendance'], 'id', 'lastCorrectedAt'>;
export type NativeLectureAttendancePage = Omit<Schema['LectureAttendancePage'], 'lecture' | 'attendance'> & {
  lecture: NativeFields<Schema['LectureAttendancePage']['lecture'], 'id', 'date' | 'deletedAt'>;
  attendance: (NativeFields<Schema['LectureRosterRow'], never, 'markedAt' | 'lastCorrectedAt'> extends infer Row ?
    Omit<Row, 'student'> & { student: NativeFields<Schema['LectureRosterIdentity'], 'id', never> } : never)[];
};
export type NativeQRStatus = Omit<Partial<NativeQRDisplay>, 'endTime'> & {
  currentToken?: string; sessionId: string; isActive: boolean; startTime?: Date | null;
  endTime?: Date | null; stoppedAt?: Date | null; timeRemaining: number; scannedCount: number; lecture: PopulatedLecture;
};
export type PopulatedLecture = Pick<LectureRecord, '_id' | 'teacherId' | 'lectureName' | 'class' | 'section'>;
export type PopulatedQR = Omit<QRRecord, 'lectureId' | 'startTime' | 'endTime'> & {
  lectureId: PopulatedLecture | null; startTime?: Date | null; endTime?: Date | null;
};
export type PopulatedEvidence = Omit<EvidenceRecord, 'lectureId'> & { lectureId: PopulatedLecture | null };
export type OwnedQR = PopulatedQR | (Omit<PopulatedEvidence, '_id'> & {
  sessionId: string; isActive: false; endTime?: Date | null;
});
export type NativeStudentPage = Omit<Schema['StudentAttendancePage'], 'attendance'> & {
  attendance: (NativeFields<Schema['AttendanceHistoryRow'], '_id' | 'studentId' | 'teacherId',
    'markedAt' | 'lastCorrectedAt'> extends infer Row ? Omit<Row, 'lectureId'> & {
      lectureId: Types.ObjectId | NativeFields<Schema['AttendanceHistoryLecture'], '_id', 'date'>
    } : never)[];
};
export type NativeTeacherPage = Omit<Schema['TeacherAttendancePage'], 'report'> & {
  report: (Omit<Schema['TeacherAttendanceRow'], 'lecture'> & {
    lecture: NativeFields<Schema['TeacherAttendanceRow']['lecture'], 'id', 'date' | 'deletedAt'>
  })[];
};
export type LectureDocument = HydratedDocument<LectureRecord>;
