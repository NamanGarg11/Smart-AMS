import type { Model, HydratedDocument } from 'mongoose';
import type { UserRecord, LectureRecord, CreatedLectureRecord, LectureCreateInput, AttendanceRecord, QRRecord } from '../types/internal.ts';
export const User: Model<UserRecord>;
export const Lecture: Omit<Model<LectureRecord>, 'create'> & {
  create(input: LectureCreateInput): Promise<HydratedDocument<CreatedLectureRecord>>;
};
export const Attendance: Model<AttendanceRecord>;
export const QRSession: Model<QRRecord>;
