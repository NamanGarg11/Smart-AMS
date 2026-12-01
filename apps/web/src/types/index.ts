import type { components, operations } from '../../../../packages/contracts/src/api';

export type User = components['schemas']['PublicUser'];
export type PublicSession = components['schemas']['PublicSession'];

export type Lecture = components['schemas']['Lecture'];
export type TeacherLecturePage = components['schemas']['TeacherLecturePage'];
export type TeacherLectureQuery = operations['getTeacherLectures']['parameters']['query'];
export type StudentLectureQuery = operations['getStudentLectures']['parameters']['query'];
export type LectureUpdateInput = components['schemas']['LectureUpdateInput'];

export interface AttendanceRecord {
  lastCorrectedAt?: string | null;
  _id: string;
  studentId: string;
  studentName: string;
  studentEmployeeId: string;
  lectureId: string;
  lectureName: string;
  class: string;
  section: string;
  teacherId: string;
  teacherName: string;
  status: 'present' | 'absent' | 'late';
  markedAt: string;
  markedBy: string;
}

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
