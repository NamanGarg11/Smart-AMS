'use client';
import { useAuth } from '@/context/AuthContext';
import { Navigation } from '@/components/layout/Navigation';
import { QRScanner } from '@/components/student/QRScanner';
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

export default function ScanPage() {
  const { user } = useAuth();
  const router = useRouter();
  const redirect = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (redirect.current) clearTimeout(redirect.current); }, []);

  if (!user || user.role !== 'student') {
    return <div>Access denied</div>;
  }

  const handleScanSuccess = () => {
    if (redirect.current) return;
    redirect.current = setTimeout(() => {
      router.push('/student/dashboard');
    }, 3000);
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <Navigation />
      
      <div id="main-content" tabIndex={-1} className="max-w-4xl mx-auto py-6 sm:px-6 lg:px-8">
        <div className="px-4 py-6 sm:px-0">
          <div className="mb-8">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-3xl font-bold text-gray-900">Scan QR Code</h1>
                <p className="mt-2 text-gray-600">
                  Scan the QR code displayed by your teacher to mark attendance
                </p>
              </div>
              <Link href="/student/dashboard">
                <Button variant="secondary">
                  ← Back to Dashboard
                </Button>
              </Link>
            </div>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6">
            <div className="flex items-center">
              <div className="flex-shrink-0">
                <span className="text-blue-600 text-xl">👨‍🎓</span>
              </div>
              <div className="ml-3">
                <h3 className="text-sm font-medium text-blue-800">
                  {user.name} ({user.employeeId})
                </h3>
                <p className="text-sm text-blue-600">
                  {user.class} - Section {user.section} • {user.department}
                </p>
              </div>
            </div>
          </div>

          <QRScanner onSuccess={handleScanSuccess} />
        </div>
      </div>
    </div>
  );
}
