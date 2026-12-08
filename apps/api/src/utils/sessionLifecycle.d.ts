import type { HydratedDocument } from 'mongoose';
import type { Actor, LectureRecord, QRRecord, ResourceId, EvidenceRecord } from '../types/internal.ts';
export function isEligibleStudent(lecture: LectureRecord, student: Pick<Actor, '_id' | 'class' | 'section'>): boolean;
export function startSession(lectureId: ResourceId, teacherId: ResourceId): Promise<
 { status: number; message: string } | { session: HydratedDocument<QRRecord>; lecture: HydratedDocument<LectureRecord>; reused: boolean }>;
export function stopSession(sessionId: string, reason?: 'stopped' | 'expired'): Promise<QRRecord | EvidenceRecord | null>;
