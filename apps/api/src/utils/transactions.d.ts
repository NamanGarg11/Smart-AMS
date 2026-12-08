import type { ClientSession, Connection } from 'mongoose';
export function runTransaction<T>(connection: Connection, callback: (session: ClientSession) => Promise<T>, options?: { budgetMs?: number }): Promise<T>;
