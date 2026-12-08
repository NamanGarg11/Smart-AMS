'use client';
import { useAuth } from '@/context/AuthContext';
import { Navigation } from '@/components/layout/Navigation';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { lectureApi, attendanceApi } from '@/lib/api';
import { attendanceDay } from '@/lib/dates';
import { getErrorMessage } from '@/lib/errors';
import type { Lecture, AttendanceRecord } from '@/types';
import { AttendancePlanner } from '@/components/student/AttendancePlanner';
import { ReportCoverageNotice } from '@/components/student/ReportCoverageNotice';

export default function StudentDashboard() {
  const { user } = useAuth();
  const [todayLectures, setTodayLectures] = useState<Lecture[]>([]);
  const [todayCount, setTodayCount] = useState(0);
  const [recentAttendance, setRecentAttendance] = useState<AttendanceRecord[]>([]);
  const [stats, setStats] = useState<{ totalLectures: number; attendedLectures: number; attendancePercentage: number } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [unknownHistory, setUnknownHistory] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [day, setDay] = useState(() => attendanceDay());

  useEffect(() => {
    if (user?.role !== 'student') return;
    const controller = new AbortController();
    const today = attendanceDay();
    setDay(today); setIsLoading(true); setError(''); setStats(null); setUnknownHistory(false);
    setTodayLectures([]); setRecentAttendance([]); setTodayCount(0);
    Promise.all([
      lectureApi.getStudentLectures({ date: today, limit: 5 }, controller.signal),
      attendanceApi.getStudentHistory({ limit: 5 }, controller.signal),
    ]).then(([lecturesResponse, attendanceResponse]) => {
      if (controller.signal.aborted) return;
      setTodayLectures(lecturesResponse.data.data.lectures);
      setTodayCount(lecturesResponse.data.data.pagination.total);
      const data = attendanceResponse.data.data;
      setRecentAttendance(data.attendance); setUnknownHistory(Boolean(data.coverage?.hasUnknownHistory));
      setStats({ totalLectures: data.statistics.totalClasses, attendedLectures: data.statistics.attendedClasses,
        attendancePercentage: data.statistics.attendancePercentage });
    }).catch(failure => {
      if (!controller.signal.aborted) setError(getErrorMessage(failure, 'Failed to load dashboard'));
    }).finally(() => { if (!controller.signal.aborted) setIsLoading(false); });
    return () => controller.abort();
  }, [user?.id, user?.role, attempt]);

  if (!user || user.role !== 'student') return <div>Access denied</div>;
  const ready = !isLoading && !error;
  const linkStyle = 'inline-flex min-h-11 items-center justify-center rounded-md border px-4 py-2 focus-visible:outline-2 focus-visible:outline-blue-700';
  const secondaryLink = `${linkStyle} border-gray-400 bg-white text-gray-900 hover:bg-gray-100`;
  const cards = [
    { name: 'Completed eligible lectures', title: 'Completed eligible lectures', value: stats?.totalLectures, icon: '📚' },
    { name: 'Attended lectures', title: 'Attended (present + late)', value: stats?.attendedLectures, icon: '✅' },
    { name: 'Attendance rate', title: 'Attendance Rate', value: stats ? `${stats.attendancePercentage}%` : undefined, icon: '%' },
  ];

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <Navigation />
      <div id="main-content" tabIndex={-1} className="max-w-7xl mx-auto p-4 sm:p-6">
        <header className="mb-8"><h1 className="text-3xl font-bold">Student Dashboard</h1>
          <p className="mt-2 text-gray-600">Welcome back, {user.name}! Track your attendance and scan QR codes.</p>
          <p className="mt-2 text-sm text-gray-600">{user.class} - Section {user.section} • {user.department}</p>
        </header>
        <ReportCoverageNotice unknown={unknownHistory} />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">{cards.map(card => <section key={card.name} aria-label={card.name} className="bg-white p-5 shadow rounded-lg flex items-center gap-4">
          <span aria-hidden="true" className="rounded bg-blue-700 p-2 text-white">{card.icon}</span><div>
            <h2 className="text-sm text-gray-600">{card.title}</h2><p className="text-lg font-medium">{isLoading ? '…' : error || card.value === undefined ? 'Unavailable' : card.value}</p>
          </div>
        </section>)}</div>
        {error && <div className="mb-6 rounded border border-red-300 bg-red-50 p-4 text-red-800"><p role="alert">{error}</p><Button className="mt-3" onClick={() => setAttempt(value => value + 1)}>Retry dashboard</Button></div>}
        <AttendancePlanner />
        <section aria-label="Quick actions" className="bg-white shadow rounded-lg p-4 sm:p-6 mb-8">
          <h2 className="text-lg font-medium mb-4">Quick Actions</h2><div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Link href="/student/scan" className={`${linkStyle} border-green-700 bg-green-700 text-white hover:bg-green-800`}>📱 Scan QR Code</Link>
            <Link href="/student/lectures" className={secondaryLink}>📋 My Lectures</Link><Link href="/student/history" className={secondaryLink}>📊 Attendance History</Link>
          </div>
        </section>
        <section aria-label="Today's lectures" className="bg-white shadow rounded-lg p-4 sm:p-6 mb-8">
          <div className="flex flex-wrap gap-3 justify-between items-center mb-4"><h2 className="text-lg font-medium">Today&apos;s Lectures</h2><span className="text-sm text-gray-600">{day} (IST)</span></div>
          {isLoading ? <p role="status" className="py-4 text-center">Loading lectures…</p> : !ready ? null : todayLectures.length === 0 ?
            <p className="text-center py-8 text-gray-600">No lectures scheduled for today! 🎉</p> : <div className="space-y-4">{todayLectures.map(lecture => <article key={lecture._id} className="border border-gray-300 rounded-lg p-4 flex flex-wrap gap-3 justify-between items-start">
              <div className="min-w-0"><h3 className="font-medium break-words">{lecture.lectureName}</h3><p className="text-sm text-gray-600">{lecture.subject} • {lecture.teacherName}</p><p className="text-sm text-gray-600">{lecture.startTime} - {lecture.endTime} IST · {lecture.status.toUpperCase()}</p></div>
              {lecture.qrSessionActive && <Link href="/student/scan" className={secondaryLink}>Scan Now</Link>}
            </article>)}</div>}
          {ready && <div className="mt-4 text-sm text-gray-600"><p>Showing {todayLectures.length} of {todayCount} lectures.</p><Link href="/student/lectures" className="text-blue-700 underline">View all today&apos;s lectures ({todayCount})</Link></div>}
        </section>
        <section aria-label="Recent attendance" className="bg-white shadow rounded-lg p-4 sm:p-6">
          <div className="flex justify-between items-center gap-3 mb-4"><h2 className="text-lg font-medium">Recent Attendance</h2><Link href="/student/history" className="text-blue-700 underline text-sm">View all</Link></div>
          {isLoading ? <p className="py-4 text-center">Loading attendance…</p> : !ready ? null : recentAttendance.length === 0 ? <p className="text-center py-8 text-gray-600">No attendance records yet. Start scanning QR codes!</p> :
            <div className="space-y-3">{recentAttendance.map(record => <article key={record._id} className="flex flex-wrap gap-3 items-center justify-between p-3 bg-gray-50 rounded-lg">
              <div><h3 className="font-medium">{record.lectureName}</h3><p className="text-sm text-gray-600">Marked by {record.teacherName}</p><p className="text-sm text-gray-600">{record.markedAt ? `${new Date(record.markedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST` : 'Not recorded'}</p></div>
              <span className={`px-2 py-1 text-xs rounded ${record.status === 'present' ? 'bg-green-100 text-green-800' : record.status === 'late' ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-800'}`}>{record.status?.toUpperCase() ?? 'UNKNOWN'}</span>
            </article>)}</div>}
        </section>
      </div>
    </div>
  );
}
