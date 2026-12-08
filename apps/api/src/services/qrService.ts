import type { ResourceId, PopulatedLecture, OwnedQR, NativeQRDisplay, NativeQRStatus } from '../types/internal.ts';
import { generateNewToken, stopQRSession, displaySession } from '../utils/qrGenerator.js';
import { QRSession, Attendance } from '../models/index.js';
import SessionEvidence from '../models/SessionEvidence.js';

const rejected = (status: number, message: string) => Object.assign(new Error(message), { code: 'QR_ACCESS_REJECTED', status });

// Match the existing Stop policy before reading or mutating live token data.
const findOwnedSession = async ({ sessionId, actorId }: { sessionId: string; actorId: ResourceId }) => {
  let session: OwnedQR | null = await QRSession.findOne({ sessionId })
    .populate<{ lectureId: PopulatedLecture | null }>('lectureId', 'teacherId lectureName class section');
  if (!session) {
    const evidence = await SessionEvidence.findById(sessionId).populate<{ lectureId: PopulatedLecture | null }>('lectureId', 'teacherId lectureName class section');
    if (evidence) session = { ...evidence.toObject(), lectureId: evidence.lectureId, sessionId: evidence._id,
      isActive: false, endTime: evidence.expiresAt };
  }
  if (!session || !session.lectureId) {
    throw rejected(404, 'QR session not found');
  }
  if (session.lectureId.teacherId.toString() !== actorId.toString()) {
    throw rejected(403, 'Access denied');
  }
  return session as OwnedQR & { lectureId: PopulatedLecture };
};

export async function refreshOwnedQR(input: { sessionId: string; actorId: ResourceId }): Promise<NativeQRDisplay> {
  await findOwnedSession(input);
  return generateNewToken(input.sessionId);
}

export async function stopOwnedQR(input: { sessionId: string; actorId: ResourceId }): Promise<void> {
  await findOwnedSession(input);
  await stopQRSession(input.sessionId);
}

export async function ownedQRStatus({ sessionId, actorId }: { sessionId: string; actorId: ResourceId }): Promise<NativeQRStatus> {
  const session = await findOwnedSession({ sessionId, actorId });
  const now = new Date();
  const active = session.isActive && now < session.endTime!;
  if (session.isActive && !active) await stopQRSession(sessionId, 'expired');
  const display: Partial<NativeQRDisplay> = active ? await displaySession(session, now.getTime()) : {};
  return {
    ...display, currentToken: display.token, sessionId: session.sessionId, isActive: active,
    startTime: session.startTime, endTime: session.endTime, stoppedAt: session.stoppedAt,
    timeRemaining: active ? Math.max(0, session.endTime!.getTime() - now.getTime()) : 0,
    scannedCount: await Attendance.countDocuments({ lectureId: session.lectureId!._id, qrSessionId: session.sessionId }),
    lecture: session.lectureId,
  };
}
