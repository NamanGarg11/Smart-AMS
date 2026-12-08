import { performance } from 'node:perf_hooks';
import { setTimeout } from 'node:timers/promises';

export const percentiles = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return Object.fromEntries([50, 95, 99].map(p => ['p' + p,
    sorted.length ? Number(sorted[Math.ceil(sorted.length * p / 100) - 1].toFixed(2)) : null]));
};

// Open deadlines never wait for a request slot: stale or saturated arrivals drop.
export async function openArrivals({ count, durationMs, maxInflight, dispatch,
  now = () => performance.now(), sleep = ms => setTimeout(ms), signal }) {
  if (!Number.isSafeInteger(count) || count < 1 || !Number.isFinite(durationMs) || durationMs <= 0 ||
      !Number.isSafeInteger(maxInflight) || maxInflight < 1) throw new Error('Invalid arrival limits');
  const start = now(), interval = durationMs / count, pending = new Set(), lags = [];
  const result = { offered: count, dispatched: 0, droppedLate: 0, droppedInflight: 0,
    droppedCancelled: 0, maxInflightObserved: 0, durationMs };
  let dispatchFailure;
  for (let index = 0; index < count; index++) {
    const deadline = start + index * interval;
    while (!signal?.aborted && now() < deadline) await sleep(Math.ceil(deadline - now()));
    const lag = Math.max(0, now() - deadline);
    if (signal?.aborted) { result.droppedCancelled += count - index; break; }
    if (lag >= interval) { result.droppedLate++; continue; }
    if (pending.size >= maxInflight) { result.droppedInflight++; continue; }
    lags.push(lag);
    result.dispatched++;
    let response;
    try { response = dispatch(index, lag); } catch (error) { dispatchFailure = error; break; }
    const request = Promise.resolve(response).then(() => pending.delete(request), error => {
      dispatchFailure ||= error; pending.delete(request);
    });
    pending.add(request);
    result.maxInflightObserved = Math.max(result.maxInflightObserved, pending.size);
  }
  await Promise.all(pending);
  if (dispatchFailure) throw dispatchFailure;
  result.elapsedMs = now() - start;
  result.schedulerLagMs = percentiles(lags);
  return result;
}

export function summarize(samples, schedule) {
  const accepted = samples.filter(s => s.status === 200 && s.body?.success && !s.body.alreadyMarked);
  const replay = samples.filter(s => s.status === 200 && s.body?.success && s.body.alreadyMarked);
  const completed = samples.filter(s => Number.isInteger(s.status)).length;
  const count = predicate => samples.filter(predicate).length;
  return { ...schedule, completed, accepted: accepted.length, successReplay: replay.length,
    rateLimited429: count(s => s.status === 429), unavailable503: count(s => s.status === 503),
    timeouts: count(s => s.timeout), expired: count(s => s.expired),
    otherErrors: count(s => !s.timeout && !s.expired && ![429, 503].includes(s.status) && !(s.status === 200 && s.body?.success)),
    failureFractionOfOffered: (schedule.offered - accepted.length - replay.length) / schedule.offered,
    offeredRps: schedule.offered / (schedule.durationMs / 1000),
    achievedRps: completed / ((schedule.elapsedMs || schedule.durationMs) / 1000),
    latencyMs: percentiles(samples.map(s => s.ms)),
    acceptedLatencyMs: percentiles(accepted.map(s => s.ms)) };
}

export function readLatencyGates(routes) {
  const byRoute = Object.fromEntries(Object.entries(routes).map(([name, route]) =>
    [name, Number.isFinite(route.acceptedLatencyMs.p95) && route.acceptedLatencyMs.p95 <= 500]));
  return { byRoute, pass: Object.keys(byRoute).length > 0 && Object.values(byRoute).every(Boolean) };
}
