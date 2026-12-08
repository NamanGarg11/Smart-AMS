'use client';
import { useAuth } from '@/context/AuthContext';
import { Navigation } from '@/components/layout/Navigation';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { lectureApi } from '@/lib/api';
import { attendanceDay } from '@/lib/dates';
import { getErrorMessage } from '@/lib/errors';
import type { Lecture } from '@/types';

export default function StudentLecturesPage() {
  const { user } = useAuth();
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState(() => attendanceDay());
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ current: 1, pages: 0, total: 0 });
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (user?.role !== 'student') return;
    const controller = new AbortController();
    setIsLoading(true); setError(''); setLectures([]);
    lectureApi.getStudentLectures({ date: selectedDate || undefined, limit: 20, page }, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      const data = response.data.data;
      const last = Math.max(1, data.pagination.pages);
      if (page > last) { setPage(last); return; }
      setLectures(data.lectures); setPagination(data.pagination);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(getErrorMessage(failure, 'Failed to load lectures'));
    }).finally(() => { if (!controller.signal.aborted) setIsLoading(false); });
    return () => controller.abort();
  }, [user?.id, user?.role, selectedDate, page, attempt]);

  if (!user || user.role !== 'student') return <div>Access denied</div>;
  const changeDate = (date: string) => { setSelectedDate(date); setPage(1); };
  const linkStyle = 'inline-flex min-h-11 items-center rounded-md bg-green-700 hover:bg-green-800 px-4 py-2 text-white focus-visible:outline-2 focus-visible:outline-blue-700';

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <Navigation />
      <div id="main-content" tabIndex={-1} className="max-w-7xl mx-auto p-4 sm:p-6">
        <div className="flex flex-wrap gap-4 items-center justify-between mb-8">
          <div><h1 className="text-3xl font-bold">My Lectures</h1><p className="mt-2 text-gray-600">View your class schedule and upcoming lectures</p></div>
          <Link href="/student/scan" className={linkStyle}>📱 Scan QR Code</Link>
        </div>
        <div className="bg-white p-4 rounded-lg shadow-md mb-6 flex flex-wrap gap-3 items-center">
          <label htmlFor="lecture-date" className="text-sm font-medium">Lecture date (Asia/Kolkata)</label>
          <input id="lecture-date" type="date" value={selectedDate} onChange={event => changeDate(event.target.value)}
            className="min-h-11 px-3 py-2 border border-gray-400 bg-white text-gray-900 rounded-md focus-visible:outline-2 focus-visible:outline-blue-700" />
          <Button variant="secondary" onClick={() => changeDate(attendanceDay())}>Today</Button>
          <Button variant="secondary" onClick={() => changeDate('')}>All dates</Button>
        </div>
        {error && <div className="mb-6 rounded border border-red-300 bg-red-50 p-4 text-red-800">
          <p role="alert">{error}</p><Button className="mt-3" onClick={() => setAttempt(value => value + 1)}>Retry lectures</Button>
        </div>}
        <section aria-label="Lecture schedule" className="bg-white shadow rounded-lg p-4 sm:p-6">
          <h2 className="text-lg font-medium mb-4">{selectedDate ? `Lectures for ${selectedDate} (IST)` : 'Lectures across all dates'}</h2>
          {isLoading ? <p role="status" className="py-8 text-center text-gray-600">Loading lectures…</p> : error ? null : lectures.length === 0 ? (
            <div className="text-center py-12 text-gray-600"><h3 className="text-lg font-medium mb-2">No lectures scheduled</h3><p>{selectedDate ? `No lectures found for ${selectedDate} (IST)` : 'No lectures found across all dates'}</p></div>
          ) : <div className="space-y-4">{lectures.map(lecture => <article key={lecture._id} className="border border-gray-300 rounded-lg p-4 sm:p-6">
            <div className="flex flex-wrap gap-4 items-start justify-between">
              <div className="min-w-0 flex-1 basis-52">
                <div className="flex flex-wrap items-center gap-3 mb-3"><h3 className="text-lg font-medium break-words">{lecture.lectureName}</h3>
                  <span className={`px-2 py-1 text-xs rounded ${lecture.status === 'active' ? 'bg-green-100 text-green-800' : lecture.status === 'cancelled' ? 'bg-red-100 text-red-800' : 'bg-blue-100 text-blue-800'}`}>{lecture.status.toUpperCase()}</span>
                </div>
                <div className="grid md:grid-cols-2 gap-4 text-sm text-gray-600">
                  <div><p><strong>Subject:</strong> {lecture.subject}</p><p><strong>Lecture #:</strong> {lecture.lectureNumber}</p><p><strong>Teacher:</strong> {lecture.teacherName}</p></div>
                  <div><p><strong>Time:</strong> {lecture.startTime} - {lecture.endTime} IST</p><p><strong>Class:</strong> {lecture.class} - {lecture.section}</p><p><strong>Date:</strong> {new Date(lecture.date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</p></div>
                </div>
                {lecture.qrSessionActive && <p className="mt-4 rounded border border-green-200 bg-green-50 p-3 text-sm text-green-800">QR Session Active - You can mark attendance now!</p>}
              </div>
              {lecture.qrSessionActive && <Link href="/student/scan" className={linkStyle}>Scan QR Now</Link>}
            </div>
          </article>)}</div>}
        </section>
        {!isLoading && !error && pagination.pages > 0 && <nav aria-label="Lecture pages" className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm">
          <p>Page {pagination.current} of {pagination.pages} · {pagination.total} lectures</p><div className="flex gap-2">
            <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous page</Button>
            <Button variant="secondary" disabled={page >= pagination.pages} onClick={() => setPage(value => value + 1)}>Next page</Button>
          </div>
        </nav>}
      </div>
    </div>
  );
}
