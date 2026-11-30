import type { components, operations } from '../../../../packages/contracts/src/api';
import type { lectureApi, qrApi } from '../../src/lib/api';
import type { QRDisplayData } from '../../src/types';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
export type StartUsesCanonicalResponse = Assert<Equal<Awaited<ReturnType<typeof lectureApi.startQR>>['data'], operations['startQRSession']['responses'][200]['content']['application/json']>>;
export type RefreshUsesCanonicalResponse = Assert<Equal<Awaited<ReturnType<typeof qrApi.refresh>>['data'], operations['refreshQRToken']['responses'][200]['content']['application/json']>>;
export type StatusUsesCanonicalResponse = Assert<Equal<Awaited<ReturnType<typeof qrApi.getStatus>>['data'], operations['getQRStatus']['responses'][200]['content']['application/json']>>;
export type StopUsesCanonicalResponse = Assert<Equal<Awaited<ReturnType<typeof qrApi.stop>>['data'], operations['stopQR']['responses'][200]['content']['application/json']>>;
export type UIUsesCanonicalProjection = Assert<Equal<QRDisplayData, Partial<Pick<components['schemas']['QRDisplayData'], 'qrCodeDataURL' | 'tokenGeneratedAt' | 'isActive'> & Pick<components['schemas']['QRStatusResponse']['data'], 'endTime'>>>>;
export type StopHasNoData = Assert<'data' extends keyof components['schemas']['QRStopResponse'] ? false : true>;
export type TerminalHasNoToken = Assert<'token' extends keyof components['schemas']['QRTerminalStatus'] ? false : true>;
export type TerminalHasOptionalNullableStart = Assert<null | undefined extends components['schemas']['QRTerminalStatus']['startTime'] ? true : false>;
export type TerminalHasOptionalNullableEnd = Assert<null | undefined extends components['schemas']['QRTerminalStatus']['endTime'] ? true : false>;
export type ActiveEndRequired = Assert<null | undefined extends components['schemas']['QRActiveStatus']['endTime'] ? false : true>;
export type LiveOrTerminalStatus = Assert<Equal<components['schemas']['QRStatusResponse']['data'], components['schemas']['QRActiveStatus'] | components['schemas']['QRTerminalStatus']>>;
