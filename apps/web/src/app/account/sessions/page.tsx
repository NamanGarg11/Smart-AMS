'use client';

import { useEffect, useState } from 'react';
import { Navigation } from '@/components/layout/Navigation';
import { authApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

import type { PublicSession } from '@/types';

const button = 'min-h-11 rounded-md border border-gray-400 px-4 py-2 text-sm focus-visible:outline-2 focus-visible:outline-blue-700 disabled:opacity-50';

export default function SessionsPage() {
  const [sessions, setSessions] = useState<PublicSession[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmAll, setConfirmAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    authApi.getSessions(page, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      const lastPage = Math.max(1, response.data.data.pagination.pages);
      if (page > lastPage) { setPage(lastPage); return; }
      setSessions(response.data.data.sessions); setPages(response.data.data.pagination.pages);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(getErrorMessage(failure, 'Unable to load sessions'));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, version]);

  const revoke = async (id?: string) => {
    setBusy(true); setError(''); setMessage('');
    try {
      let currentSessionRevoked = true;
      if (id) currentSessionRevoked = (await authApi.revokeSession(id)).data.data.currentSessionRevoked;
      else await authApi.logoutAll();
      setConfirmAll(false);
      // Confirmed own/all revocation clears auth in the API/context event path;
      // do not depend on a second profile request succeeding during an outage.
      if (currentSessionRevoked) return;
      else {
        setMessage('Session signed out.');
        setVersion(value => value + 1);
      }
    } catch (failure) {
      setError(getErrorMessage(failure, 'Sign-out could not be confirmed. Reload and review before retrying.'));
      setConfirmAll(false);
    } finally { setBusy(false); }
  };

  return <div className="min-h-screen bg-gray-50 text-gray-900">
    <Navigation />
    <div id="main-content" tabIndex={-1} className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-3xl font-semibold">Your sessions</h1>
      <p className="mt-2 text-sm text-gray-600">Review active sign-ins and revoke access you no longer need. Device names and location are not collected here.</p>
      <p className="mt-2 text-sm text-gray-600">Sessions expire after seven days without activity or thirty days after sign-in. Closing a browser does not sign you out.</p>
      {error && <div className="my-4"><p role="alert" className="text-sm text-red-700">{error}</p>
        <button type="button" onClick={() => { setConfirmAll(false); setVersion(value => value + 1); }} className={`${button} mt-2`}>Reload sessions</button></div>}
      <p role="status" className="my-3 text-sm text-green-800">{message}</p>
      {loading ? <p role="status">Loading sessions…</p> : <ul className="space-y-3">
        {sessions.map(session => <li key={session.id} className="rounded-lg border border-gray-200 bg-white p-4">
          <p className="font-medium">{session.current ? 'This session' : 'Another session'}</p>
          <p className="mt-1 text-sm text-gray-600">Signed in {new Date(session.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</p>
          <p className="text-sm text-gray-600">Last activity {new Date(session.lastSeenAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</p>
          <button type="button" disabled={busy} aria-label={`Sign out ${session.current ? 'this session' : 'session'} ${session.id}`} onClick={() => void revoke(session.id)} className={`${button} mt-3`}>Sign out {session.current ? 'this session' : 'session'}</button>
        </li>)}
      </ul>}
      {pages > 1 && <div className="my-4 flex flex-wrap items-center gap-3 text-sm">
        <button type="button" disabled={loading || busy || page <= 1} className={button} onClick={() => setPage(value => value - 1)}>Previous sessions</button>
        <span>Page {page} of {pages}</span>
        <button type="button" disabled={loading || busy || page >= pages} className={button} onClick={() => setPage(value => value + 1)}>Next sessions</button>
      </div>}
      <div className="mt-6 border-t border-gray-300 pt-5">
        {confirmAll ? <>
          <p className="mb-3 text-sm">Sign out every active session, including this one? You will need to sign in again.</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={busy} onClick={() => void revoke()} className={`${button} border-red-700 text-red-800`}>Confirm sign out everywhere</button>
            <button type="button" disabled={busy} onClick={() => setConfirmAll(false)} className={button}>Cancel</button>
          </div>
        </> : <button type="button" disabled={busy} onClick={() => setConfirmAll(true)} className={`${button} border-red-700 text-red-800`}>Sign out everywhere</button>}
      </div>
    </div>
  </div>;
}
