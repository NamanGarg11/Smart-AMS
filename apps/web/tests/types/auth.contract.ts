import type { components } from '../../../../packages/contracts/src/api';
import type { authApi } from '../../src/lib/api';
import type { User, RegistrationInput, PublicSession } from '../../src/types';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
export type NullableProfileImage = Assert<null extends User['profileImage'] ? true : false>;
export type TeacherOmitsCohort = Assert<'class' extends keyof Extract<User, { role: 'teacher' }> ? false : true>;
export type LegacyStudentMayOmitCohort = Assert<undefined extends Extract<User, { role: 'student' }>['class'] ? true : false>;
export type RegistrationRequiresStudentClass = Assert<undefined extends Extract<RegistrationInput, { role: 'student' }>['class'] ? false : true>;
export type ProfileUsesCanonicalUser = Assert<Equal<Awaited<ReturnType<typeof authApi.getProfile>>['data']['data']['user'], User>>;
export type SessionUsesCanonicalRow = Assert<Equal<Awaited<ReturnType<typeof authApi.getSessions>>['data']['data']['sessions'][number], PublicSession>>;
export type RegistrationUsesCanonicalInput = Assert<Equal<Parameters<typeof authApi.register>[0], components['schemas']['RegistrationInput']>>;

export type TeacherInvitationIsOptional = Assert<undefined extends Extract<RegistrationInput, { role: 'teacher' }>['inviteToken'] ? true : false>;
