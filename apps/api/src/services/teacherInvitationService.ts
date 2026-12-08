import type { ClientSession } from 'mongoose';
import type { Schema, InvitationRecord, ResourceId } from '../types/internal.ts';
import { createHash, randomBytes } from 'node:crypto';
import validator from 'validator';
import TeacherInvitation from '../models/TeacherInvitation.js';
import { isAccountEmail } from '../utils/accountIdentity.ts';

export const teacherInvitationDenied = () => Object.assign(
  new Error('Teacher accounts are institution-managed. Contact your institution'), { status: 403 });
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export function requireRegistrationAllowed({ role, inviteToken }: Pick<Schema['RegistrationInput'], 'role' | 'inviteToken'>, teacherInvitesEnabled = false): void {
  if (role !== 'student' && !(role === 'teacher' && teacherInvitesEnabled === true && typeof inviteToken === 'string' && tokenPattern.test(inviteToken))) {
    throw teacherInvitationDenied();
  }
}

export function invitationIdentity({ email, employeeId, department }: { email: unknown; employeeId: unknown; department: unknown }): Pick<InvitationRecord, 'email' | 'employeeId' | 'department'> {
  if (typeof email !== 'string' || !isAccountEmail(email.trim()) ||
      typeof employeeId !== 'string' || !/^[a-zA-Z0-9]{3,20}$/.test(employeeId.trim()) ||
      typeof department !== 'string' || department.trim().length < 2 || department.trim().length > 50) {
    throw new Error('Invalid invitation identity');
  }
  // Same validator version and default normalization as registration's
  // express-validator normalizeEmail(), including Gmail/Googlemail aliases.
  const canonicalEmail = validator.normalizeEmail(email.trim());
  if (!canonicalEmail) throw new Error('Invalid invitation identity');
  return { email: canonicalEmail, employeeId: employeeId.trim(), department: department.trim() };
}

export function validateTeacherInvitation(input: unknown) {
  if (!input || Object.getPrototypeOf(input) !== Object.prototype ||
      Object.keys(input).some(key => !['email', 'employeeId', 'department', 'issuerIdentity', 'lifetimeHours'].includes(key))) {
    throw new Error('Invalid invitation input');
  }
  const submitted = input as Record<string, unknown>;
  const identity = invitationIdentity({ email: submitted.email, employeeId: submitted.employeeId, department: submitted.department });
  const lifetimeHours = submitted.lifetimeHours ?? 24;
  if (typeof submitted.issuerIdentity !== 'string' || !submitted.issuerIdentity.trim() || submitted.issuerIdentity.trim().length > 100 ||
      typeof lifetimeHours !== 'number' || !Number.isInteger(lifetimeHours) || lifetimeHours < 1 || lifetimeHours > 168) {
    throw new Error('Invalid invitation lifetime or issuer');
  }
  return { ...identity, issuerIdentity: submitted.issuerIdentity.trim(), lifetimeHours };
}

export function prepareTeacherInvitation(input: unknown, now = new Date()): { token: string; record: InvitationRecord } {
  const { lifetimeHours, ...claims } = validateTeacherInvitation(input);
  if (!Number.isFinite(now.getTime())) throw new Error('Invalid invitation clock');
  const token = randomBytes(32).toString('base64url');
  return { token, record: { _id: hash(token), ...claims,
    createdAt: now, expiresAt: new Date(now.getTime() + lifetimeHours * 3600000) } };
}

export async function findTeacherInvitation({ body, transaction }: { body: Schema['RegistrationInput']; transaction: ClientSession }): Promise<InvitationRecord> {
  if (typeof body.inviteToken !== 'string' || !tokenPattern.test(body.inviteToken)) throw teacherInvitationDenied();
  let identity;
  try { identity = invitationIdentity(body); } catch { throw teacherInvitationDenied(); }
  const now = new Date();
  const invitation = await TeacherInvitation.findOne({ _id: hash(body.inviteToken), ...identity,
    consumedAt: null, expiresAt: { $gt: now } }).session(transaction).lean();
  if (!invitation) throw teacherInvitationDenied();
  return invitation;
}

export async function consumeTeacherInvitation({ invitationId, userId, transaction }: { invitationId: string; userId: ResourceId; transaction: ClientSession }): Promise<void> {
  const now = new Date();
  const consumed = await TeacherInvitation.updateOne({ _id: invitationId, consumedAt: null, expiresAt: { $gt: now } },
    { $set: { consumedAt: now, consumedBy: userId } }, { session: transaction });
  if (!consumed.matchedCount) throw teacherInvitationDenied();
}
