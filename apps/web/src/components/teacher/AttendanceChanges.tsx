'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { attendanceApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

export interface EditableAttendance {
  student: { id: string; name: string };
  status: 'present' | 'late' | 'absent';
  revision?: number | null;
}
interface AuditEntry {
  _id: string;
  reason: string;
  actorId: string;
  createdAt: string;
  before: { status: string; revision: number } | null;
  after: { status: string; revision: number };
}
interface Props {
  lectureId: string;
  record: EditableAttendance;
  mode: 'edit' | 'audit';
  onClose: () => void;
  onReload: () => Promise<void>;
  onSaved: () => Promise<void>;
}
const control = 'min-h-11 rounded-md border border-gray-400 bg-white px-3 py-2 text-gray-900 focus-visible:outline-2 focus-visible:outline-blue-700 disabled:opacity-50';

export function AttendanceChanges({ lectureId, record, mode, onClose, onReload, onSaved }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const [status, setStatus] = useState(record.status);
  const [reason, setReason] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reloadRequired, setReloadRequired] = useState(false);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [retry, setRetry] = useState(0);
  useEffect(() => { heading.current?.focus(); return () => request.current?.abort(); }, []);

  useEffect(() => {
    if (mode !== 'audit') return;
    const controller = new AbortController();
    setBusy(true); setError('');
    attendanceApi.getAudit(lectureId, record.student.id, { page, limit: 10 }, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      setEntries(response.data.data.entries);
      setPages(response.data.data.pagination.pages);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(getErrorMessage(failure, 'Unable to load changes'));
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [mode, lectureId, record.student.id, page, retry]);

  const review = (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (reason.trim().length < 3) { setError('Enter a reason of at least 3 characters.'); return; }
    setReviewing(true);
  };
  const save = async () => {
    if (busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError('');
    try {
      await attendanceApi.correct(lectureId, record.student.id,
        { status, reason: reason.trim(), expectedRevision: record.revision ?? null }, controller.signal);
      if (!controller.signal.aborted) await onSaved();
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(getErrorMessage(failure, 'Save could not be confirmed. Reload attendance before retrying.'));
      setReviewing(false); setReloadRequired(true);
    } finally { if (!controller.signal.aborted) setBusy(false); }
  };
  const reload = async () => {
    setBusy(true);
    try { await onReload(); setReloadRequired(false); setReviewing(false); setError(''); }
    catch { setError('Unable to reload attendance. Try again before saving.'); }
    finally { setBusy(false); }
  };

  return <section aria-labelledby="attendance-change-heading" className="mb-6 rounded-lg border border-blue-300 bg-white p-5 text-gray-900 sm:p-6">
    <div className="mb-3 flex items-start justify-between gap-4">
      <h3 id="attendance-change-heading" tabIndex={-1} ref={heading} className="text-lg font-semibold focus-visible:outline-2 focus-visible:outline-blue-700">
        {mode === 'edit' ? 'Update attendance' : 'Attendance changes'}: {record.student.name}
      </h3>
      <button type="button" onClick={onClose} disabled={busy} className={control}>Close</button>
    </div>
    {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
    {mode === 'edit' ? <>
      <p className="mb-3 text-sm text-gray-600">Current status: {record.status}. Use this for a correction or a student without a phone/camera. Every saved change records your identity, reason and time.</p>
      <form onSubmit={review} className="space-y-4">
        <div>
          <label htmlFor="attendance-new-status" className="mb-1 block text-sm font-medium">New attendance status</label>
          <select id="attendance-new-status" value={status} disabled={busy || reviewing || reloadRequired}
            onChange={event => setStatus(event.target.value as typeof status)} className={control}>
            <option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option>
          </select>
        </div>
        <div>
          <label htmlFor="attendance-reason" className="mb-1 block text-sm font-medium">Reason for this change</label>
          <textarea id="attendance-reason" value={reason} required minLength={3} maxLength={1000} rows={3}
            disabled={busy || reviewing} onChange={event => setReason(event.target.value)} className={`${control} w-full`} />
          <p className="mt-1 text-sm text-gray-600">Use a factual attendance reason. Avoid unrelated personal or medical details.</p>
        </div>
        {!reviewing && !reloadRequired && <button type="submit" disabled={busy} className={control}>Review change</button>}
        {reviewing && <div className="rounded-md border border-blue-200 bg-blue-50 p-4">
          <p className="mb-3 font-medium">Confirm {status} for {record.student.name}</p>
          <p className="mb-3 whitespace-pre-wrap text-sm">{reason.trim()}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={busy} onClick={save} className="min-h-11 rounded-md bg-blue-700 px-4 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-50">{busy ? 'Saving…' : 'Confirm and save'}</button>
            <button type="button" disabled={busy} onClick={() => setReviewing(false)} className={control}>Back to editing</button>
          </div>
        </div>}
        {reloadRequired && <button type="button" disabled={busy} onClick={reload} className={control}>Reload attendance</button>}
      </form>
    </> : <>
      {busy ? <p role="status">Loading changes…</p> : error ? <button type="button" onClick={() => setRetry(value => value + 1)} className={control}>Retry changes</button> : entries.length === 0 ? <p>No teacher changes recorded.</p> : <ol className="space-y-3">
        {entries.map(entry => <li key={entry._id} className="rounded-md border border-gray-200 p-3">
          <p className="font-medium">{entry.before?.status || 'No record'} → {entry.after.status}</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm">{entry.reason}</p>
          <p className="mt-1 text-sm text-gray-600">{new Date(entry.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST · Teacher ID: {entry.actorId}</p>
        </li>)}
      </ol>}
      {pages > 1 && <div className="mt-4 flex items-center gap-3 text-sm">
        <button type="button" disabled={busy || page <= 1} onClick={() => setPage(value => value - 1)} className={control}>Previous changes</button>
        <span>Page {page} of {pages}</span>
        <button type="button" disabled={busy || page >= pages} onClick={() => setPage(value => value + 1)} className={control}>Next changes</button>
      </div>}
    </>}
    <p className="mt-4 text-sm text-gray-600">If an attendance result is disputed, review the change history and contact the lecture teacher. No timing flag automatically changes a student&apos;s status.</p>
  </section>;
}
