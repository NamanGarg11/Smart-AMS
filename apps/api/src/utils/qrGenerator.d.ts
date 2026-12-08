import type { QRRecord, PopulatedQR, OwnedQR, NativeQRDisplay } from '../types/internal.ts';
export type ParsedScan = { sessionId: string; lectureId: string; token: string; timestamp: number; protocol?: 'legacy-uuid-v1' | 'hmac-v1'; teacherId?: string; keyId?: string; slot?: number };
export function parseQRData(qrData: unknown): ParsedScan | null;
export function validateQRScan(qrData: unknown): Promise<{ valid: false; message: string } | { valid: true; session: QRRecord; acceptedAt: Date; scan: ParsedScan }>;
export function generateNewToken(sessionId: string): Promise<NativeQRDisplay>;
export function displaySession(session: QRRecord | PopulatedQR | OwnedQR, now?: number): Promise<NativeQRDisplay>;
export { stopSession as stopQRSession } from './sessionLifecycle.js';
