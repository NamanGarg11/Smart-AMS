// Compile-only checks; this file is never imported by the runtime test runner.
import type { AttendanceForecast, AttendanceForecastStatus, AttendancePlannerInput, planAttendance } from '../../src/utils/attendancePlanner.ts';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;
type Input<T extends AttendancePlannerInput> = T;
type Status<T extends AttendanceForecastStatus> = T;

type ReturnsForecast = Assert<Equal<ReturnType<typeof planAttendance>, AttendanceForecast>>;
type ForecastLiteral = Assert<Equal<AttendanceForecast['forecastOnly'], true>>;
type NullableCounts = Assert<Equal<AttendanceForecast['remainingClasses' | 'maxAdditionalMisses' | 'recoveryClasses'], number | null>>;
type NullableScenario = Assert<Equal<AttendanceForecast['canReachTargetWithinScenario'], boolean | null>>;
type UnknownTarget = Assert<Equal<AttendancePlannerInput['targetPercent'], unknown>>;
type UnknownScenario = Assert<Equal<AttendancePlannerInput['remainingClasses'], unknown>>;

// @ts-expect-error Historical attendance counts must already be numeric.
type RejectStringAttended = Input<{ attended: string; total: number; targetPercent: unknown }>;
// @ts-expect-error Historical total counts must already be numeric.
type RejectStringTotal = Input<{ attended: number; total: string; targetPercent: unknown }>;
// @ts-expect-error Forecast statuses cannot invent an attendance permission.
type RejectUnsupportedStatus = Status<'allowed_to_skip'>;
