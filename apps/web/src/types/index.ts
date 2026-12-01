import type { components, operations } from '../../../../packages/contracts/src/api';

export type User = components['schemas']['PublicUser'];
export type PublicSession = components['schemas']['PublicSession'];

export type Lecture = components['schemas']['Lecture'];
export type TeacherLecturePage = components['schemas']['TeacherLecturePage'];
export type TeacherLectureQuery = operations['getTeacherLectures']['parameters']['query'];
export type StudentLectureQuery = operations['getStudentLectures']['parameters']['query'];
export type LectureUpdateInput = components['schemas']['LectureUpdateInput'];

export type AttendanceRecord = components['schemas']['AttendanceHistoryRow'];
export type AttendanceMarkInput = components['schemas']['AttendanceMarkInput'];
export type AttendanceMarkRecord = components['schemas']['AttendanceMarkRecord'];
export type StudentAttendancePage = components['schemas']['StudentAttendancePage'];
export type LectureAttendancePage = components['schemas']['LectureAttendancePage'];
export type LectureRosterRow = components['schemas']['LectureRosterRow'];
export type AttendanceReportPage = components['schemas']['TeacherAttendancePage'];
export type StudentAttendanceQuery = operations['getStudentAttendance']['parameters']['query'];
export type AttendanceCorrectionInput = components['schemas']['AttendanceCorrectionInput'];
export type AttendanceAuditEntry = components['schemas']['AttendanceAuditEntry'];
export type AttendanceAuditQuery = operations['getAttendanceAudit']['parameters']['query'];
export type AttendanceReportQuery = operations['getAttendanceReport']['parameters']['query'];

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data?: T;
  error?: string;
}

export type RegistrationInput = components['schemas']['RegistrationInput'];
export type LoginInput = components['schemas']['LoginInput'];

export type LectureInput = components['schemas']['LectureInput'];
export type QueryParams = Record<string, string | number | undefined>;

// UI state permits clearing a stale image while retaining the session timing.
export type QRDisplayData = Partial<Pick<components['schemas']['QRDisplayData'],
  'qrCodeDataURL' | 'tokenGeneratedAt' | 'isActive'> &
  Pick<components['schemas']['QRStatusResponse']['data'], 'endTime'>>;
