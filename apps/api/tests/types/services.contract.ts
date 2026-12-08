import type { Types } from 'mongoose';
import type { Actor, StudentActor, Schema, NativeLecture, NativeCreatedLecture, NativeCorrectedAttendance, UserRecord, NativeQRStatus } from '../../src/types/internal.ts';
import { recordAttendance } from '../../src/services/attendanceService.ts';
import { correctAttendance } from '../../src/services/attendanceCorrectionService.ts';
import { getLecture, createLecture, listTeacherLectures } from '../../src/services/lectureService.ts';
import { registerAccount, loginAccount } from '../../src/services/authService.ts';
import { ownedQRStatus, refreshOwnedQR } from '../../src/services/qrService.ts';
import { lectureAttendanceReport, studentAttendanceReport } from '../../src/services/attendanceReportService.ts';
import { consumeTeacherInvitation } from '../../src/services/teacherInvitationService.ts';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type IsAny<T> = 0 extends 1 & T ? true : false;
declare const student: StudentActor;
declare const teacher: Actor & { role: 'teacher' };
declare const id: Types.ObjectId;
declare const correction: Schema['AttendanceCorrectionInput'];
declare const registration: Schema['RegistrationInput'];

recordAttendance({ student, qrData: 'synthetic payload' });
correctAttendance({ actorId: id, lectureId: id, studentId: id, submittedBody: correction, requestId: 'synthetic', features: { attendanceOverrides: true } });
getLecture({ actor: teacher, lectureId: id.toString() });
registerAccount({ body: registration, teacherInvitesEnabled: false });
refreshOwnedQR({ actorId: id, sessionId: 'synthetic-session' });

// @ts-expect-error A teacher is not a known student actor.
recordAttendance({ student: teacher, qrData: 'synthetic payload' });
// @ts-expect-error Database resource IDs cannot be numeric.
getLecture({ actor: teacher, lectureId: 42 });
// @ts-expect-error A revision is numeric/null, never an unreviewed string.
correctAttendance({ actorId: id, lectureId: id, studentId: id, submittedBody: { ...correction, expectedRevision: '1' }, requestId: 'synthetic', features: { attendanceOverrides: true } });
// @ts-expect-error Direct correction callers must supply their reviewed feature policy.
correctAttendance({ actorId: id, lectureId: id, studentId: id, submittedBody: correction, requestId: 'synthetic' });
// @ts-expect-error Public registration cannot provision an invented administrator role.
registerAccount({ body: { ...registration, role: 'administrator' } });
// @ts-expect-error QR public IDs are strings, not database ObjectIds.
refreshOwnedQR({ actorId: id, sessionId: id });
// @ts-expect-error Plain DB invitation consumption always needs the transaction.
consumeTeacherInvitation({ invitationId: 'synthetic-hash', userId: id });

type LectureResult = Awaited<ReturnType<typeof getLecture>>;
export type CheckedLectureDate = Assert<Equal<LectureResult['date'], Date>>;
export type CheckedCreatedLecture = Assert<Equal<Awaited<ReturnType<typeof createLecture>>, NativeCreatedLecture>>;
export type CheckedCreatedDefaults = Assert<Equal<Awaited<ReturnType<typeof createLecture>>['totalStudents'], number>>;
export type CheckedCreatedQRTime = Assert<Equal<Awaited<ReturnType<typeof createLecture>>['qrSessionStartTime'], Date | null>>;
export type CheckedLectureIdentity = Assert<Equal<LectureResult['_id'], Types.ObjectId>>;
export type CheckedLegacyDate = Assert<Equal<LectureResult['createdAt'], Date | null | undefined>>;
export type CheckedLegacyCount = Assert<Equal<LectureResult['totalStudents'], number | null>>;
export type CheckedCorrectionResult = Assert<Equal<Awaited<ReturnType<typeof correctAttendance>>, NativeCorrectedAttendance>>;
export type CheckedAuthRecord = Assert<Equal<Awaited<ReturnType<typeof loginAccount>>['user'], UserRecord>>;
export type CheckedQRResult = Assert<Equal<Awaited<ReturnType<typeof ownedQRStatus>>, NativeQRStatus>>;
export type CheckedSummaryCount = Assert<Equal<Awaited<ReturnType<typeof listTeacherLectures>>['summary']['activeSessions'], number>>;
export type CheckedNoAnySummary = Assert<Equal<IsAny<Awaited<ReturnType<typeof listTeacherLectures>>['summary']['activeSessions']>, false>>;
export type CheckedRosterPolicy = Assert<Equal<Awaited<ReturnType<typeof lectureAttendanceReport>>['features']['attendanceOverridesEnabled'], boolean>>;
export type CheckedReportCoverage = Assert<Equal<Awaited<ReturnType<typeof studentAttendanceReport>>['coverage'], Schema['AttendanceHistoryCoverage']>>;

declare const nativeLecture: NativeLecture;
// @ts-expect-error Service results have native Dates before the HTTP JSON boundary.
const serializedDate: string = nativeLecture.date;
// @ts-expect-error Private roster identities are excluded from derived lecture results.
const roster = nativeLecture.roster;
declare const nativeCorrection: NativeCorrectedAttendance;
declare const createdLecture: NativeCreatedLecture;
// @ts-expect-error New lecture schema defaults must not be optional or null counters.
const invalidCreated: NativeCreatedLecture = { ...createdLecture, totalStudents: null };
// @ts-expect-error A correction cannot return a string revision.
const invalidCorrection: NativeCorrectedAttendance = { ...nativeCorrection, revision: '2' };
void serializedDate; void roster; void invalidCorrection; void invalidCreated;
