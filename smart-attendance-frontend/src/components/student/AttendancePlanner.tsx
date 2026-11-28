'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { attendanceApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

interface Forecast {
  status: 'at_target' | 'below_target' | 'unreachable' | 'no_history' | 'incomplete_history';
  attendedClasses: number;
  totalClasses: number;
  targetPercent: number;
  remainingClasses: number | null;
  maxAdditionalMisses: number | null;
  recoveryClasses: number | null;
  canReachTargetWithinScenario: boolean | null;
}

function explanation(result: Forecast) {
  if (result.status === 'incomplete_history') return 'Historical enrollment is incomplete. Ask your teacher to review the records before relying on a forecast.';
  if (result.status === 'no_history') return 'No completed eligible lectures are recorded yet. A forecast will be available once attendance history exists.';
  if (result.status === 'unreachable') return 'A 100% target cannot be recovered while earlier absences remain in your record. Ask your teacher about any incorrect records.';
  if (result.status === 'below_target') return `Attend ${result.recoveryClasses} consecutive eligible classes to reach your chosen target, assuming no further misses.`;
  if (result.maxAdditionalMisses === 0) return 'No additional misses fit your chosen target and scenario. Keep attending to build a margin.';
  return `At most ${result.maxAdditionalMisses} additional missed ${result.maxAdditionalMisses === 1 ? 'class fits' : 'classes fit'} your chosen target${result.remainingClasses === null ? '' : ' within this scenario'}.`;
}

export function AttendancePlanner() {
  const [target, setTarget] = useState('75');
  const [remaining, setRemaining] = useState('');
  const [subject, setSubject] = useState('');
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const clear = () => { setForecast(null); setError(''); };
  const calculate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); clear();
    try {
      const response = await attendanceApi.getPlanner({ targetPercent: target,
        remainingClasses: remaining === '' ? undefined : remaining,
        subject: subject.trim() || undefined }, controller.signal);
      if (!controller.signal.aborted) setForecast(response.data.data.forecast);
    } catch (failure) {
      if (!controller.signal.aborted) setError(getErrorMessage(failure, 'Unable to calculate a forecast. Please try again.'));
    } finally { if (!controller.signal.aborted) setBusy(false); }
  };

  return (
    <section aria-labelledby="planner-heading" className="mb-8 rounded-lg border border-blue-200 bg-white p-5 text-gray-900 sm:p-6">
      <h2 id="planner-heading" className="text-xl font-semibold">Can I skip?</h2>
      <p className="mt-2 max-w-2xl text-sm text-gray-600">Explore your attendance margin using completed lectures. Choose your own target; this does not set your institution&apos;s requirement.</p>
      <form onSubmit={calculate} className="mt-5 grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="planner-target" className="mb-1 block text-sm font-medium">Target attendance (%)</label>
          <input id="planner-target" type="number" min="0.01" max="100" step="0.01" required disabled={busy}
            value={target} onChange={event => { setTarget(event.target.value); clear(); }}
            className="min-h-11 w-full rounded-md border border-gray-400 bg-white px-3 focus-visible:outline-2 focus-visible:outline-blue-600" />
        </div>
        <div>
          <label htmlFor="planner-remaining" className="mb-1 block text-sm font-medium">Remaining classes in your scenario</label>
          <input id="planner-remaining" type="number" min="0" max="1000000" step="1" disabled={busy}
            aria-describedby="planner-scenario" value={remaining} onChange={event => { setRemaining(event.target.value); clear(); }}
            placeholder="Optional" className="min-h-11 w-full rounded-md border border-gray-400 bg-white px-3 focus-visible:outline-2 focus-visible:outline-blue-600" />
        </div>
        <div>
          <label htmlFor="planner-subject" className="mb-1 block text-sm font-medium">Subject contains</label>
          <input id="planner-subject" type="text" maxLength={100} disabled={busy} value={subject}
            onChange={event => { setSubject(event.target.value); clear(); }} placeholder="All subjects"
            className="min-h-11 w-full rounded-md border border-gray-400 bg-white px-3 focus-visible:outline-2 focus-visible:outline-blue-600" />
        </div>
        <p id="planner-scenario" className="text-sm text-gray-600 sm:col-span-3">The optional remaining-class count is hypothetical, not a verified timetable. Leaving it blank means the future schedule is unknown.</p>
        <button type="submit" disabled={busy} className="min-h-11 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-60 sm:justify-self-start">
          {busy ? 'Calculating…' : 'Calculate forecast'}
        </button>
      </form>
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
      <div role="status" aria-live="polite" aria-atomic="true" className="mt-4">
        {forecast && <>
          <p className="text-base font-medium">{explanation(forecast)}</p>
          <p className="mt-2 text-sm text-gray-600">{forecast.attendedClasses} attended (present + late) / {forecast.totalClasses} completed eligible lectures. Chosen target: {forecast.targetPercent}%.</p>
          {forecast.canReachTargetWithinScenario === false && <p className="mt-2 text-sm text-amber-800">This target cannot be reached within the remaining classes in your scenario.</p>}
        </>}
      </div>
      <p className="mt-3 text-sm font-medium text-gray-700">Forecast only. This is not permission to miss a class.</p>
    </section>
  );
}
