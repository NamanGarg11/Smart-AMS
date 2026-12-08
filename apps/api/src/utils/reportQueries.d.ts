import type { AttendanceRecord, EvidenceRecord, Actor, QueryInput, NativeStudentPage, NativeTeacherPage, ResourceId, Schema } from '../types/internal.ts';
export function reportOptions(query: QueryInput): { page: number; limit: number; start?: number; end?: number; subject?: string; class?: string; section?: string };
export function studentReport(actor: Actor, target: { _id: ResourceId; class?: string; section?: string }, query: QueryInput): Promise<NativeStudentPage>;
export function teacherReport(actor: Actor, query: QueryInput): Promise<NativeTeacherPage>;
export function boundaryReview(record: AttendanceRecord | undefined, evidence: EvidenceRecord | undefined): Schema['LectureRosterRow']['boundaryReview'];
