import type { FilterQuery } from 'mongoose';
import type { LectureRecord, LectureDocument, NativeLecture } from '../types/internal.ts';
export function withAttendanceCounts(lectures: (LectureDocument | LectureRecord)[]): Promise<NativeLecture[]>;
export function attendanceSortedLectures(filter: FilterQuery<LectureRecord>, page: number, limit: number): Promise<LectureDocument[]>;
export function liveQrFilter(now?: Date): Record<string, unknown>;
