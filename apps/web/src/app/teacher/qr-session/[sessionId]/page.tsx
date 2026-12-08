'use client';
import { getErrorMessage } from '@/lib/errors';
import type { QRDisplayData } from '@/types';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { QRDisplay } from '@/components/teacher/QRDisplay';
import { qrApi } from '@/lib/api';

export default function QRSessionPage() {
  const params = useParams();
  const sessionId = params.sessionId as string;
  const [sessionData, setSessionData] = useState<QRDisplayData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setSessionData(null);
    setIsLoading(true);
    setError('');
    const fetchSessionData = async () => {
      try {
        const response = await qrApi.getStatus(sessionId, controller.signal);
        if (controller.signal.aborted) return;
        if (response.data.success) {
          setSessionData(response.data.data);
        } else {
          setError('Session not found');
        }
      } catch (failure: unknown) {
        if (!controller.signal.aborted) setError(getErrorMessage(failure, 'Failed to load session'));
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    };
    fetchSessionData();
    return () => controller.abort();
  }, [sessionId, attempt]);

  if (isLoading) {
    return (
      <div id="main-content" tabIndex={-1} className="min-h-screen bg-gray-900 flex items-center justify-center">
        <div className="text-white text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-white mx-auto mb-4"></div>
          <p>Loading QR session...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div id="main-content" tabIndex={-1} className="min-h-screen bg-gray-900 flex items-center justify-center">
        <div className="text-white text-center">
          <div className="text-4xl mb-4">❌</div>
          <h1 className="text-xl font-bold mb-2">Session Error</h1>
          <p role="alert">{error}</p>
          <button className="mt-4 rounded border px-4 py-2" onClick={() => setAttempt(value => value + 1)}>Retry session</button>
        </div>
      </div>
    );
  }

  return <div id="main-content" tabIndex={-1}><QRDisplay key={sessionId} sessionId={sessionId} initialData={sessionData} /></div>;
}
