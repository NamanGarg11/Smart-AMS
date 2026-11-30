import type { components } from '../../../../packages/contracts/src/api';

export type User = components['schemas']['PublicUser'];
export type PublicSession = components['schemas']['PublicSession'];

export interface Lecture {
  _id: string;
  lectureNumber: string;
  lectureName: string;
  subject: string;
  class: string;
  section: string;
  department: string;
  teacherId: string;
  teacherName: string;
  date: string;
  startTime: string;
  endTime: string;
  status: 'scheduled' | 'active' | 'completed' | 'cancelled';
  qrSessionActive: boolean;
  qrSessionStartTime?: string;
  qrSessionEndTime?: string;
  totalStudents: number;
  presentStudents: number;
  absentStudents: number;
  lateStudents: number;
  attendedStudents: number;
  attendancePercentage: number | null;
  rosterCoverage: 'frozen' | 'unknown';
  activeQrSessionId?: string | null;
}

export interface TeacherLecturePage {
  lectures: Lecture[];
  summary: { totalLectures: number; activeSessions: number };
  pagination: { current: number; pages: number; total: number };
}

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

export interface QRSession {
  sessionId: string;
  qrCodeDataURL: string;
  qrData: string;
  startTime: string;
  endTime: string;
  duration: number;
  refreshInterval: number;
}

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data?: T;
  error?: string;
}

export type RegistrationInput = components['schemas']['RegistrationInput'];
export type LoginInput = components['schemas']['LoginInput'];

export type LectureInput = Pick<Lecture, 'lectureNumber' | 'lectureName' | 'subject' | 'class' | 'section' | 'date' | 'startTime' | 'endTime'>;
export type QueryParams = Record<string, string | number | undefined>;

export interface QRDisplayData {
  qrCodeDataURL?: string;
  endTime?: string;
  tokenGeneratedAt?: string;
  isActive?: boolean;
}
