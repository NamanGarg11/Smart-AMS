export type AttendancePlannerInput = {
  attended: number;
  total: number;
  targetPercent: unknown;
  remainingClasses?: unknown;
  hasUnknownHistory?: boolean;
};

export type AttendanceForecastStatus = 'at_target' | 'below_target' | 'unreachable' | 'no_history' | 'incomplete_history';

export type AttendanceForecast = {
  targetPercent: number;
  attendedClasses: number;
  totalClasses: number;
  remainingClasses: number | null;
  maxAdditionalMisses: number | null;
  recoveryClasses: number | null;
  canReachTargetWithinScenario: boolean | null;
  forecastOnly: true;
  status: AttendanceForecastStatus;
};

const invalid = () => Object.assign(new Error('Enter a target between 0.01 and 100 percent and a whole remaining-class count from 0 to 1000000'), { status: 400 });

export function planAttendance({ attended, total, targetPercent, remainingClasses, hasUnknownHistory = false }: AttendancePlannerInput): AttendanceForecast {
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(attended) || total < 0 || attended < 0 || attended > total) throw invalid();
  if (typeof targetPercent !== 'string' || !/^\d{1,3}(\.\d{1,2})?$/.test(targetPercent)) throw invalid();
  const [whole, fraction = ''] = targetPercent.split('.');
  const basisPoints = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (basisPoints < 1 || basisPoints > 10000) throw invalid();
  let remaining: number | null = null;
  if (remainingClasses !== undefined) {
    if (typeof remainingClasses !== 'string' || !/^\d+$/.test(remainingClasses) || Number(remainingClasses) > 1000000) throw invalid();
    remaining = Number(remainingClasses);
  }
  const result: AttendanceForecast = { targetPercent: basisPoints / 100, attendedClasses: attended, totalClasses: total,
    remainingClasses: remaining, maxAdditionalMisses: null, recoveryClasses: null, canReachTargetWithinScenario: null,
    forecastOnly: true, status: hasUnknownHistory ? 'incomplete_history' : total === 0 ? 'no_history' : 'at_target' };
  if (hasUnknownHistory || total === 0) return result;
  const a = BigInt(attended), t = BigInt(total), r = BigInt(basisPoints), denominator = 10000n;
  const deficit = r * t - denominator * a;
  if (deficit <= 0n) {
    const misses = denominator * a / r - t;
    result.maxAdditionalMisses = Number(remaining === null ? misses : misses < BigInt(remaining) ? misses : BigInt(remaining));
    result.recoveryClasses = 0;
    result.canReachTargetWithinScenario = remaining === null ? null : true;
  } else {
    result.status = basisPoints === 10000 ? 'unreachable' : 'below_target';
    result.maxAdditionalMisses = 0;
    if (basisPoints < 10000) {
      const gain = denominator - r;
      result.recoveryClasses = Number((deficit + gain - 1n) / gain);
    }
    result.canReachTargetWithinScenario = remaining === null ? null :
      result.recoveryClasses !== null && result.recoveryClasses <= remaining;
  }
  return result;
}
