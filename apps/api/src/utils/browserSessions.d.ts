import type { ClientSession, HydratedDocument } from 'mongoose';
import type { UserRecord, BrowserSession, AuthSessionRecord } from '../types/internal.ts';
export function credentialTag(user: Pick<UserRecord, 'role' | 'password'>): string;
export function issueSession(user?: UserRecord | null, previous?: BrowserSession | null, transaction?: ClientSession): Promise<{
 token: string; record: HydratedDocument<AuthSessionRecord>; csrfToken: string;
}>;
