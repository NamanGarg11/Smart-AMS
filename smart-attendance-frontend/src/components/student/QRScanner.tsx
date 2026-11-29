'use client';
import { getErrorMessage } from '@/lib/errors';
import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Scanner, type IDetectedBarcode } from '@yudiel/react-qr-scanner';
import { Button } from '@/components/ui/button';
import { attendanceApi } from '@/lib/api';
import { toast } from 'sonner';

interface QRScannerProps {
  onSuccess?: (result: string) => void;
  onError?: (error: string) => void;
}

export function QRScanner({ onSuccess, onError }: QRScannerProps) {
  const [isScanning, setIsScanning] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [qrText, setQrText] = useState('');
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [scanHistory, setScanHistory] = useState<Array<{ time: string; result: string }>>([]);
  const request = useRef<AbortController | null>(null);
  const confirmed = useRef(false);
  const mounted = useRef(false);
  const cameraActive = useRef(false);
  const cameraGeneration = useRef(0);
  const generation = cameraGeneration.current;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; cameraActive.current = false; request.current?.abort(); };
  }, []);

  const remember = (result: string) => setScanHistory(previous => [{
    time: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }), result,
  }, ...previous.slice(0, 4)]);

  const submit = async (raw: string) => {
    // Both entry paths use this synchronous guard before React can render.
    if (!mounted.current || request.current || confirmed.current || !raw.trim()) return;
    const controller = new AbortController();
    request.current = controller;
    setIsProcessing(true);
    setError('');
    try {
      if (raw.length > 4096) throw new Error('Invalid QR code: data is too long');
      let data;
      try { data = JSON.parse(raw); } catch { throw new Error('Invalid QR code format'); }
      if (!data || Array.isArray(data) || typeof data !== 'object' ||
          !['sessionId', 'lectureId', 'token'].every(key => typeof data[key] === 'string' && data[key].trim())) {
        throw new Error('QR code missing required information');
      }
      const response = await attendanceApi.mark(raw, controller.signal);
      if (controller.signal.aborted) return;
      if (response.data.success !== true) throw new Error(response.data.message || 'Failed to confirm attendance');
      const lecture = response.data.data?.lecture?.lectureName;
      if (typeof lecture !== 'string' || !lecture) throw new Error('Attendance confirmation was incomplete. Check your attendance history before retrying.');
      const status = response.data.data.attendance?.status;
      const message = `Attendance confirmed for ${lecture}.${status ? ` Recorded status: ${status}.` : ''}`;
      confirmed.current = true;
      setConfirmation(message);
      setQrText('');
      cameraActive.current = false;
      setIsScanning(false);
      remember(`✅ ${message}`);
      toast.success(message);
      onSuccess?.(raw);
    } catch (failure: unknown) {
      if (controller.signal.aborted) return;
      const uncertain = axios.isAxiosError(failure) && !failure.response;
      const message = uncertain
        ? 'Attendance could not be confirmed. Check your attendance history before retrying; if the code expired, scan the latest one.'
        : getErrorMessage(failure, 'Failed to confirm attendance. Please retry.');
      setError(message);
      cameraActive.current = false;
      setIsScanning(false);
      remember(`❌ ${message}`);
      onError?.(message);
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setIsProcessing(false);
    }
  };

  const handleScan = (result: IDetectedBarcode[]) => {
    const data = result?.[0]?.rawValue;
    if (cameraActive.current && generation === cameraGeneration.current && data) void submit(data);
  };

  const handleError = () => {
    if (!mounted.current || !cameraActive.current || generation !== cameraGeneration.current || request.current || confirmed.current) return;
    const message = 'Camera access failed. Allow camera access and try again, use manual entry, or ask your teacher to mark attendance.';
    cameraActive.current = false;
    setIsScanning(false);
    setError(message);
    onError?.(message);
  };

  const disabled = isProcessing || Boolean(confirmation);
  return (
    <div className="space-y-6">
      <div aria-live="polite" role="status" className="text-sm text-green-800">
        {confirmation || (isProcessing ? 'Submitting attendance…' : '')}
      </div>
      {error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-4 text-red-800">{error}</p>}
      <div className="bg-white p-6 rounded-lg shadow-md">
        <div className="flex flex-wrap gap-3 justify-between items-center mb-4">
          <h3 className="text-lg font-medium text-gray-900">QR Code Scanner</h3>
          <Button onClick={() => { setError(''); cameraGeneration.current++; cameraActive.current = !cameraActive.current; setIsScanning(cameraActive.current); }} disabled={disabled}>
            {isScanning ? '📹 Stop Scanner' : '📱 Start Scanner'}
          </Button>
        </div>
        {isScanning ? (
          <div className="space-y-4">
            <div className="relative bg-black rounded-lg overflow-hidden" style={{ height: '300px' }}>
              <Scanner key={generation} onScan={handleScan} onError={handleError} paused={isProcessing} allowMultiple={false}
                scanDelay={1000} sound={false} styles={{ container: { width: '100%', height: '300px', position: 'relative' } }} />
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
                <div className="border-2 border-white border-dashed rounded-lg p-8 text-white text-center">
                  Position QR code in frame
                </div>
              </div>
              {isProcessing && <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-20 text-white">Submitting attendance…</div>}
            </div>
            <div className="bg-blue-50 p-4 rounded-lg text-sm text-blue-800">
              Point your camera at the teacher&apos;s current QR code. Hold steady until attendance is confirmed.
            </div>
          </div>
        ) : (
          <div className="text-center py-8 text-gray-500">
            <div className="text-4xl mb-4">📷</div>
            <p>Click &quot;Start Scanner&quot; to open your camera and scan QR codes</p>
            <p className="text-sm mt-2">Allow camera permissions when prompted, or use manual entry below.</p>
          </div>
        )}
      </div>
      {scanHistory.length > 0 && (
        <div className="bg-white p-6 rounded-lg shadow-md text-gray-900">
          <h4 className="font-medium text-gray-900 mb-4">Recent Scans</h4>
          <div className="space-y-2">
            {scanHistory.map((scan, index) => (
              <div key={index} className="flex flex-wrap gap-2 justify-between items-center p-2 bg-gray-50 rounded">
                <span className="text-sm">{scan.result}</span><span className="text-xs text-gray-500">{scan.time} IST</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="bg-white p-6 rounded-lg shadow-md">
        <h4 className="font-medium text-gray-900 mb-4">Manual Entry (If camera doesn&apos;t work)</h4>
        <p id="manual-qr-help" className="mb-4 text-sm text-gray-600">Paste the current QR data, or ask your teacher to mark attendance if you cannot scan or paste it.</p>
        <form onSubmit={event => { event.preventDefault(); void submit(qrText); }} className="space-y-4">
          <div>
            <label htmlFor="manual-qr-data" className="block text-sm font-medium text-gray-700 mb-2">Paste QR Code Data:</label>
            <textarea id="manual-qr-data" aria-describedby="manual-qr-help" value={qrText}
              onChange={event => setQrText(event.target.value)} disabled={disabled} maxLength={4096}
              placeholder="Paste the QR code data here..." rows={3}
              className="w-full p-3 border border-gray-300 rounded-md bg-white text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <Button type="submit" disabled={!qrText.trim() || disabled}>
            {isProcessing ? 'Submitting attendance…' : 'Mark Attendance'}
          </Button>
        </form>
      </div>
    </div>
  );
}
