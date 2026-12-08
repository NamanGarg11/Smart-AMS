"use client";

import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import Link from 'next/link';
import { BookOpen, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { Navigation } from '@/components/layout/Navigation';
import { Button } from '@/components/ui/button';
import { attendanceApi, lectureApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import type { Lecture, TeacherLecturePage } from '@/types';

export default function TeacherLecturesPage() {
  const { user } = useAuth();
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const [summary, setSummary] = useState<TeacherLecturePage['summary'] | null>(null);
  const [attendance, setAttendance] = useState<{ average: number | null; unknown: number } | null>(null);
  const [pagination, setPagination] = useState({ current: 1, pages: 0, total: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [processingLectureId, setProcessingLectureId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'date' | 'status' | 'attendance'>('date');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const starting = useRef<AbortController | null>(null);
  useEffect(() => () => { starting.current?.abort(); }, []);

  useEffect(() => {
    if (user?.role !== 'teacher') return;
    const controller = new AbortController();
    setIsLoading(true); setError(''); setLectures([]); setSummary(null); setAttendance(null);
    Promise.all([
      lectureApi.getTeacherLectures({ limit: 20, page, sortBy }, controller.signal),
      attendanceApi.getReport({ limit: 1 }, controller.signal),
    ]).then(([lecturesResponse, reportResponse]) => {
      if (controller.signal.aborted) return;
      const data: TeacherLecturePage = lecturesResponse.data.data;
      const last = Math.max(1, data.pagination.pages);
      if (page > last) { setPage(last); return; }
      setLectures(data.lectures); setSummary(data.summary); setPagination(data.pagination);
      setAttendance({ average: reportResponse.data.data.summary.averageAttendance,
        unknown: reportResponse.data.data.coverage.unknownRosterLectures });
    }).catch(failure => {
      if (!controller.signal.aborted) setError(getErrorMessage(failure, 'Failed to load lectures'));
    }).finally(() => { if (!controller.signal.aborted) setIsLoading(false); });
    return () => controller.abort();
  }, [user?.id, user?.role, page, sortBy, attempt]);

  const handleStartQR = async (lectureId: string) => {
    if (starting.current) return;
    const controller = new AbortController();
    starting.current = controller;
    setProcessingLectureId(lectureId); setActionError('');
    try {
      const response = await lectureApi.startQR(lectureId, controller.signal);
      if (controller.signal.aborted) return;
      if (!response.data.success) throw new Error(response.data.message || 'Failed to start QR session');
      toast.success('QR session started. Use View QR if the new window does not open.');
      window.open(`/teacher/qr-session/${response.data.data.sessionId}`, '_blank', 'noopener,noreferrer');
      setAttempt(value => value + 1);
    } catch (failure) {
      if (!controller.signal.aborted) setActionError(axios.isAxiosError(failure) && !failure.response
        ? 'QR start could not be confirmed. Retry to recover the active session.'
        : getErrorMessage(failure, 'Failed to start QR session. Please retry.'));
    } finally {
      if (starting.current === controller) starting.current = null;
      if (!controller.signal.aborted) setProcessingLectureId(null);
    }
  };

  if (!user || user.role !== 'teacher') return <div>Access denied</div>;
  const count = (value?: number) => isLoading ? '…' : error ? 'Unavailable' : value ?? 'Unavailable';
  const statusColor = (status: string) => status === 'active' ? 'text-emerald-300 border-emerald-600 bg-emerald-900/20' :
    status === 'completed' ? 'text-gray-300 border-gray-600 bg-gray-700/20' : status === 'cancelled' ?
      'text-red-300 border-red-700 bg-red-900/20' : 'text-blue-300 border-blue-600 bg-blue-900/20';
  const linkStyle = 'inline-flex min-h-9 items-center justify-center rounded-md border border-gray-600 px-3 py-2 text-sm hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-purple-300';

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 text-gray-100">
      <Navigation />
      <div id="main-content" tabIndex={-1} className="max-w-7xl mx-auto px-6 py-8 min-w-0">
        <div className="flex flex-wrap gap-4 items-center justify-between mb-6">
          <h1 className="text-2xl font-bold">My Lectures</h1>
          <Link href="/teacher/create-lecture" className={`${linkStyle} bg-purple-700`}><Plus className="w-4 h-4 mr-2" />New Lecture</Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <section aria-label="Total lectures" className="bg-gray-800/50 border border-gray-700 rounded-2xl p-6">
            <h2 className="text-gray-300 text-sm">Total Lectures</h2><p className="text-2xl font-bold mt-1">{count(summary?.totalLectures)}</p>
          </section>
          <section aria-label="Active sessions" className="bg-gray-800/50 border border-gray-700 rounded-2xl p-6">
            <h2 className="text-gray-300 text-sm">Active Sessions</h2><p className="text-2xl font-bold mt-1">{count(summary?.activeSessions)}</p>
          </section>
          <section aria-label="Completed roster attendance" className="bg-gray-800/50 border border-gray-700 rounded-2xl p-6">
            <h2 className="text-gray-300 text-sm">Completed roster attendance</h2>
            <p className="text-2xl font-bold mt-1">{isLoading ? '…' : error || !attendance ? 'Unavailable' : attendance.average == null ? 'Unknown' : `${attendance.average}%`}</p>
            <p className="text-xs text-gray-300 mt-2">Present + late across completed frozen rosters, including retained history.</p>
          </section>
        </div>
        {attendance && attendance.unknown > 0 && <p className="mb-6 rounded border border-amber-600 p-4 text-amber-200">Some completed lectures have unknown rosters. The attendance average covers frozen rosters only.</p>}
        {actionError && <p role="alert" className="mb-6 rounded border border-red-600 p-4">{actionError}</p>}
        {error && <div className="mb-6 rounded border border-red-600 p-4"><p role="alert">{error}</p><Button className="mt-3" onClick={() => setAttempt(value => value + 1)}>Retry lectures</Button></div>}
        <div className="bg-gray-800/30 border border-gray-700 rounded-2xl overflow-hidden">
          <div className="p-6 border-b border-gray-700 flex flex-wrap gap-3 justify-between items-center">
            <h2 className="text-lg font-semibold">All Lectures ({summary?.totalLectures ?? '…'})</h2>
            <label htmlFor="lecture-sort" className="sr-only">Sort lectures</label>
            <select id="lecture-sort" value={sortBy} onChange={event => { setSortBy(event.target.value as 'date' | 'status' | 'attendance'); setPage(1); }}
              className="min-h-11 bg-gray-800 border border-gray-500 rounded-lg px-3 py-2 text-sm text-gray-100 focus-visible:outline-2 focus-visible:outline-purple-300">
              <option value="date">Sort by Date</option><option value="status">Sort by Status</option>
              <option value="attendance">Attendance (highest first)</option>
            </select>
          </div>
          {sortBy === 'attendance' && <p className="px-6 py-3 text-sm text-gray-300">Present + late across each frozen roster. Unknown rosters appear last.</p>}
          {isLoading ? <p role="status" className="text-center py-12 text-gray-300">Loading lectures…</p> : error ? null : lectures.length === 0 ? (
            <div className="text-center p-12"><BookOpen className="w-8 h-8 mx-auto mb-4 text-purple-300" />
              <h3 className="font-medium mb-3">No lectures created yet</h3><Link href="/teacher/create-lecture" className="text-purple-300 underline">Create First Lecture</Link>
            </div>
          ) : <div className="divide-y divide-gray-700">{lectures.map(lecture => <article key={lecture._id} className="p-6">
            <div className="flex flex-wrap gap-4 items-start justify-between">
              <div className="min-w-0 flex-1 basis-52">
                <div className="flex flex-wrap items-center gap-3 mb-4"><h3 className="text-lg font-semibold break-words">{lecture.lectureName}</h3>
                  <span className={`px-3 py-1 text-xs rounded-full border ${statusColor(lecture.status)}`}>{lecture.status.toUpperCase()}</span>
                  {lecture.qrSessionActive && <span className="text-sm text-emerald-300">QR LIVE</span>}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4 text-sm text-gray-300">
                  <div><p>{lecture.subject}</p><p className="text-xs">Lecture #{lecture.lectureNumber}</p></div>
                  <div><p>{lecture.class} - {lecture.section}</p><p className="text-xs">{new Date(lecture.date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })} · {lecture.startTime} - {lecture.endTime} IST</p></div>
                  <div>{lecture.attendancePercentage == null ? <p>{lecture.status === 'scheduled' ? 'Roster freezes when attendance starts' : 'Historical roster unknown'}</p> : <>
                    <p>Attended (present + late): {lecture.attendedStudents}/{lecture.totalStudents} · {lecture.attendancePercentage}%</p>
                    <div className="w-full bg-gray-700 rounded-full h-2 mt-2" role="progressbar" aria-label={`${lecture.lectureName} attendance`} aria-valuenow={lecture.attendancePercentage} aria-valuemin={0} aria-valuemax={100}>
                      <div className="bg-purple-500 h-2 rounded-full" style={{ width: `${lecture.attendancePercentage}%` }} />
                    </div>
                  </>}</div>
                </div>
                {lecture.qrSessionActive && lecture.qrSessionEndTime && <p className="text-xs text-emerald-300">QR expires {new Date(lecture.qrSessionEndTime).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {lecture.status === 'scheduled' && !lecture.qrSessionActive && <Button onClick={() => void handleStartQR(lecture._id)} disabled={processingLectureId !== null} className="bg-emerald-700 hover:bg-emerald-600">{processingLectureId === lecture._id ? 'Starting…' : 'Start QR'}</Button>}
                {lecture.qrSessionActive && lecture.activeQrSessionId && <Link href={`/teacher/qr-session/${lecture.activeQrSessionId}`} target="_blank" rel="noopener noreferrer" className={`${linkStyle} bg-blue-800`}>View QR</Link>}
                <Link href={`/teacher/attendance/${lecture._id}`} className={linkStyle}>Attendance</Link>
              </div>
            </div>
          </article>)}</div>}
        </div>
        {!isLoading && !error && pagination.pages > 0 && <nav aria-label="Lecture pages" className="mt-6 flex flex-wrap gap-3 items-center justify-between text-sm">
          <p>Page {pagination.current} of {pagination.pages} · {pagination.total} lectures</p>
          <div className="flex gap-2"><Button variant="secondary" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous page</Button>
            <Button variant="secondary" disabled={page >= pagination.pages} onClick={() => setPage(value => value + 1)}>Next page</Button></div>
        </nav>}
      </div>
    </div>
  );
}
