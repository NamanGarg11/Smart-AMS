'use client';
import type { QRDisplayData } from '@/types';
import axios from 'axios';
import Image from 'next/image';
import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { qrApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import { toast } from 'sonner';

interface QRDisplayProps {
  sessionId: string;
  initialData?: QRDisplayData | null;
}

export function QRDisplay({ sessionId, initialData }: QRDisplayProps) {
  const [qrData, setQrData] = useState(initialData);
  const [now, setNow] = useState(Date.now);
  const [isActive, setIsActive] = useState(initialData?.isActive !== false);
  const [isStopping, setIsStopping] = useState(false);
  const [error, setError] = useState('');
  const [stopError, setStopError] = useState('');
  const stopping = useRef(false);
  const refreshNow = useRef<() => void>(() => {});
  const stopRequest = useRef<AbortController | null>(null);
  const endTime = qrData?.endTime ? new Date(qrData.endTime).getTime() : 0;
  const tokenTime = qrData?.tokenGeneratedAt ? new Date(qrData.tokenGeneratedAt).getTime() : 0;
  const timeRemaining = Math.max(0, endTime - now);
  const tokenTimeRemaining = Math.max(0, tokenTime + 6000 - now);
  const active = isActive && timeRemaining > 0;
  // Current and previous six-second slots are accepted; hide stale images.
  const canScan = active && Boolean(qrData?.qrCodeDataURL) && now < tokenTime + 12000;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let pending = false;
    let timer: ReturnType<typeof setTimeout>;
    let request: AbortController | null = null;
    const refresh = async () => {
      if (disposed || pending || stopping.current) return;
      clearTimeout(timer);
      pending = true;
      request = new AbortController();
      try {
        const response = await qrApi.refresh(sessionId, request.signal);
        if (disposed || stopping.current) return;
        if (!response.data.success) throw new Error(response.data.message || 'QR refresh failed');
        setQrData(previous => ({ ...previous, ...response.data.data }));
        setNow(Date.now());
        setError('');
        if (response.data.data.isActive === false) setIsActive(false);
      } catch (failure: unknown) {
        if (disposed || stopping.current) return;
        if (axios.isAxiosError(failure) && [400, 404].includes(failure.response?.status || 0)) {
          setIsActive(false);
        } else {
          if (axios.isAxiosError(failure) && [401, 403].includes(failure.response?.status || 0)) {
            setQrData(previous => ({ ...previous, qrCodeDataURL: undefined }));
          }
          setError(getErrorMessage(failure, 'QR refresh failed. Please retry.'));
        }
      } finally {
        pending = false;
        if (!disposed && !stopping.current) timer = setTimeout(refresh, 6000);
      }
    };
    refreshNow.current = refresh;
    timer = setTimeout(refresh, 6000);
    return () => {
      disposed = true;
      clearTimeout(timer);
      request?.abort();
      stopRequest.current?.abort();
      refreshNow.current = () => {};
    };
  }, [sessionId, active]);

  const handleStopSession = async () => {
    if (stopping.current) return;
    stopping.current = true;
    setIsStopping(true);
    setStopError('');
    const request = new AbortController();
    stopRequest.current = request;
    try {
      const response = await qrApi.stop(sessionId, request.signal);
      if (request.signal.aborted) return;
      if (!response.data.success) throw new Error(response.data.message || 'Failed to stop session');
      setIsActive(false);
      toast.success('QR session stopped successfully');
    } catch (failure: unknown) {
      if (request.signal.aborted) return;
      stopping.current = false;
      setStopError(getErrorMessage(failure, 'Failed to stop session. Please retry.'));
      refreshNow.current();
    } finally {
      if (!request.signal.aborted) setIsStopping(false);
    }
  };

  const formatTime = (milliseconds: number) => {
    const seconds = Math.floor(milliseconds / 1000);
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  };

  if (!qrData) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-900 to-purple-900 flex flex-col items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl p-8 max-w-md w-full text-center">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900 mb-2">
            📚 Attendance QR Code
          </h1>
          <p className="text-gray-600">
            Students: Scan this QR code to mark your attendance
          </p>
        </div>

        {/* QR Code Display */}
        {active ? (
          <div className="mb-6">
            {canScan && qrData.qrCodeDataURL ? (
            <div className="bg-white p-4 rounded-xl border-4 border-gray-200 inline-block">
              <Image
                src={qrData.qrCodeDataURL}
                alt="Attendance QR Code"
                width={256}
                height={256}
                unoptimized
                className="w-64 h-64 mx-auto"
              />
            </div>
            ) : <p role="status" className="p-6 text-gray-700">Waiting for a current QR code. Please retry the refresh.</p>}
            
            {/* Token Refresh Indicator */}
            <div className="mt-4">
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div 
                  className="bg-blue-600 h-2 rounded-full transition-all duration-1000"
                  style={{ width: `${(tokenTimeRemaining / 6000) * 100}%` }}
                ></div>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                QR refreshes every 6 seconds for security
              </p>
            </div>
          </div>
        ) : (
          <div className="mb-6 text-center">
            <div className="text-6xl mb-4">⏰</div>
            <h2 className="text-xl font-semibold text-red-600">Session Expired</h2>
            <p className="text-gray-600">This QR session has ended</p>
          </div>
        )}

        {/* Session Info */}
        <div className="space-y-3 mb-6">
          <div className="flex justify-between items-center p-3 bg-gray-50 rounded-lg">
            <span className="text-sm font-medium text-gray-700">Session Time:</span>
            <span className={`text-sm font-mono ${timeRemaining > 30000 ? 'text-green-600' : timeRemaining > 10000 ? 'text-yellow-600' : 'text-red-600'}`}>
              {formatTime(timeRemaining)}
            </span>
          </div>
          
          <div className="flex justify-between items-center p-3 bg-gray-50 rounded-lg">
            <span className="text-sm font-medium text-gray-700">Status:</span>
            <span className={`text-sm font-medium ${active ? 'text-green-600' : 'text-red-600'}`}>
              {active ? '🟢 ACTIVE' : '🔴 EXPIRED'}
            </span>
          </div>

          <div className="flex justify-between items-center p-3 bg-gray-50 rounded-lg">
            <span className="text-sm font-medium text-gray-700">Session ID:</span>
            <span className="text-sm font-mono text-gray-600">
              {sessionId.slice(0, 8)}...
            </span>
          </div>
        </div>

        {/* Controls */}
        <div className="space-y-3">
          {(stopError || error) && <p role="alert" className="text-sm text-red-700">{stopError || error}</p>}
          {active && error && <Button onClick={() => refreshNow.current()} disabled={isStopping} variant="secondary">Retry QR refresh</Button>}
          {active && (
            <Button
              onClick={handleStopSession}
              disabled={isStopping}
              className="w-full"
            >
              {isStopping ? 'Stopping session…' : '🛑 Stop Session'}
            </Button>
          )}
          
          <Button
            onClick={() => window.close()}
            variant="secondary"
            className="w-full"
          >
            Close Window
          </Button>
        </div>

        {/* Instructions */}
        <div className="mt-6 text-left">
          <h4 className="font-medium text-gray-900 mb-2">📋 Instructions:</h4>
          <ul className="text-sm text-gray-600 space-y-1">
            <li>• Keep this window open during class</li>
            <li>• Students scan with their mobile phones</li>
            <li>• QR code changes every 6 seconds</li>
            <li>• Session lasts for 1 minute</li>
          </ul>
        </div>
      </div>

      {/* Fullscreen Toggle */}
      <button
        onClick={() => document.documentElement.requestFullscreen()}
        className="mt-4 text-white text-sm opacity-70 hover:opacity-100"
      >
        📺 Click for fullscreen view
      </button>
    </div>
  );
}
