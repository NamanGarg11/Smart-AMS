import type { FilterQuery } from 'mongoose';
import type { LectureRecord, Actor, QueryInput } from '../types/internal.ts';
export function studentLectureQuery(actor: Actor, query: QueryInput): { filter: FilterQuery<LectureRecord>; sort: { date: -1; startTime: -1; _id: -1 }; page: number; limit: number; skip: number };
