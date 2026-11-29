import { randomUUID } from 'node:crypto';
import { Lecture, QRSession, User } from '../models/index.js';
import SessionEvidence from '../models/SessionEvidence.js';
import { readQRKeys } from './qrProtocol.js';
import { DATABASE_MAX_TIME_MS } from '../config/database.js';

const failure = (status, message) => ({ status, message });

async function finishRetained(evidence, transaction, reason) {
  if (!evidence || evidence.endedAt) return evidence;
  const now = new Date();
  await SessionEvidence.updateOne({ _id: evidence._id, endedAt: { $exists: false } }, {
    $set: { endedAt: new Date(Math.min(now.getTime(), evidence.expiresAt.getTime())), endedReason: reason,
      ...(reason === 'stopped' ? { stoppedAt: now } : {}) },
  }, { session: transaction });
  await Lecture.updateOne({ _id: evidence.lectureId, activeQrSessionId: evidence._id }, {
    $set: { status: 'completed', qrSessionActive: false },
  }, { session: transaction });
  return evidence;
}

async function finish(session, transaction, reason) {
  const lecture = await Lecture.findById(session.lectureId).session(transaction);
  if (!lecture) throw new Error('Lecture not found');
  const now = new Date();
  const endedAt = new Date(Math.min(now.getTime(), session.endTime.getTime()));
  const terminal = { endedAt, endedReason: reason, ...(reason === 'stopped' ? { stoppedAt: now } : {}) };
  await SessionEvidence.updateOne({ _id: session.sessionId }, {
    $setOnInsert: { lectureId: lecture._id, teacherId: lecture.teacherId, protocol: session.protocol,
      keyId: session.keyId, startTime: session.startTime, expiresAt: session.endTime },
    $set: terminal,
  }, { upsert: true, session: transaction });
  await QRSession.updateOne({ _id: session._id, isActive: true }, {
    $set: { isActive: false, ...(reason === 'stopped' ? { stoppedAt: now } : {}) },
  }, { session: transaction });
  // An old session may never terminate a different, newer session's lecture.
  const current = !lecture.activeQrSessionId || lecture.activeQrSessionId === session.sessionId;
  if (current) await Lecture.updateOne({ _id: lecture._id }, {
    $set: { qrSessionActive: false, status: 'completed' },
  }, { session: transaction });
  return session;
}

export async function startSession(lectureId, teacherId) {
  const ring = readQRKeys();
  return QRSession.db.transaction(async transaction => {
    const lecture = await Lecture.findById(lectureId).session(transaction);
    if (!lecture || lecture.deletedAt) return failure(404, 'Lecture not found');
    if (!lecture.teacherId.equals(teacherId)) return failure(403, 'Access denied');
    if (lecture.status === 'active') {
      const existing = await QRSession.findOne({ lectureId: lecture._id, isActive: true }).session(transaction);
      if (existing && existing.endTime > new Date()) return { session: existing, lecture, reused: true };
      if (existing) await finish(existing, transaction, 'expired');
      else {
        const retained = lecture.activeQrSessionId ? await SessionEvidence.findById(lecture.activeQrSessionId).session(transaction) : null;
        if (retained && !retained.endedAt && retained.expiresAt > new Date()) return failure(409, 'QR payload is unavailable; stop this session before retrying');
        if (retained) await finishRetained(retained, transaction, 'expired');
        else await Lecture.updateOne({ _id: lecture._id }, { status: 'completed', qrSessionActive: false }, { session: transaction });
      }
      return failure(409, 'Lecture has ended and cannot be reopened');
    }
    if (lecture.status !== 'scheduled') return failure(409, 'Lecture cannot be started in its current state');
    const roster = await User.find({ role: 'student', isActive: true, class: lecture.class, section: lecture.section })
      .select('_id name employeeId email').session(transaction).lean();
    const startTime = new Date();
    const endTime = new Date(startTime.getTime() + 60000);
    const sessionId = randomUUID();
    lecture.set({ status: 'active', qrSessionActive: true, activeQrSessionId: sessionId,
      qrSessionStartTime: startTime, qrSessionEndTime: endTime, rosterFrozenAt: startTime,
      roster: roster.map(student => ({ studentId: student._id, name: student.name, employeeId: student.employeeId, email: student.email })),
      totalStudents: roster.length });
    await lecture.save({ session: transaction });
    const [session] = await QRSession.create([{ sessionId, lectureId: lecture._id, teacherId,
      protocol: 'hmac-v1', keyId: ring.activeId, startTime, endTime, isActive: true }], { session: transaction });
    await SessionEvidence.create([{ _id: sessionId, lectureId: lecture._id, teacherId,
      protocol: session.protocol, keyId: session.keyId, startTime, expiresAt: endTime }], { session: transaction });
    return { session, lecture, reused: false };
  }, { maxCommitTimeMS: DATABASE_MAX_TIME_MS });
}

export async function stopSession(sessionId, reason = 'stopped') {
  return QRSession.db.transaction(async transaction => {
    const session = await QRSession.findOne({ sessionId }).session(transaction);
    if (!session) return finishRetained(await SessionEvidence.findById(sessionId).session(transaction), transaction, reason);
    if (!session.isActive) return session;
    return finish(session, transaction, reason);
  }, { maxCommitTimeMS: DATABASE_MAX_TIME_MS });
}

export async function reconcileExpiredSessions(limit = 100) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Reconciliation limit must be between 1 and 100');
  const expired = await QRSession.find({ isActive: true, endTime: { $lte: new Date() } }).select('sessionId').limit(limit);
  for (const session of expired) await stopSession(session.sessionId, 'expired');
  const retained = expired.length < limit ? await SessionEvidence.find({ endedAt: { $exists: false },
    expiresAt: { $lte: new Date() } }).select('_id').limit(limit - expired.length) : [];
  for (const evidence of retained) await stopSession(evidence._id, 'expired');
  return expired.length + retained.length;
}

export function isEligibleStudent(lecture, student) {
  return lecture.rosterFrozenAt ? lecture.roster.some(row => row.studentId.equals(student._id)) :
    lecture.class === student.class && lecture.section === student.section;
}
