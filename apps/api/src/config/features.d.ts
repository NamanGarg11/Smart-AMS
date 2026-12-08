import type { Features, LectureRecord } from '../types/internal.ts';
export function attendanceOverridesEnabled(features: Features | undefined, lecture: Pick<LectureRecord, 'class' | 'section' | '_id' | 'rosterFrozenAt' | 'deletedAt' | 'status'>): boolean;
