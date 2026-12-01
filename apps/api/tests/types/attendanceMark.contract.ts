import type { components } from '../../../../packages/contracts/src/api.d.ts';
import { serializeAttendanceMark } from '../../src/utils/attendanceMark.ts';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Wire = components['schemas']['AttendanceMarkRecord'];
type Native = Parameters<typeof serializeAttendanceMark>[0];
type ResultIsCanonical = Assert<Equal<ReturnType<typeof serializeAttendanceMark>, Wire>>;
type CurrentStatus = Assert<Equal<Native['status'], Wire['status']>>;
type NativeDateAdapter = Assert<Equal<Native['acceptedAt'], Date | null | undefined>>;
type NativeIdAdapter = Assert<Equal<Native['_id'], { toString(): string }>>;
type PrivateEvidenceExcluded = Assert<Extract<keyof Wire | keyof Native,
  'ipAddress' | 'userAgent' | 'qrProtocol' | 'qrSessionId' | 'qrKeyId' | 'qrSlot' |
  'writePreparedAt' | 'validationDelayMs' | 'lastCorrectedBy' | '__v'> extends never ? true : false>;
// @ts-expect-error Trusted native dates must be adapted before reaching the wire.
type RejectWireDateAsNative = Assert<Wire['acceptedAt'] extends Native['acceptedAt'] ? true : false>;
// @ts-expect-error Only documented attendance statuses can enter the serializer.
type RejectUnsupportedStatus = Assert<'excused' extends Native['status'] ? true : false>;
