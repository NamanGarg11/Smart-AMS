"use client";

import { useEffect, useState } from 'react';
import { BookOpen, Calendar, BarChart3, Plus } from 'lucide-react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { Navigation } from '@/components/layout/Navigation';
import { Button } from '@/components/ui/button';
import { lectureApi } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import type { Lecture, TeacherLecturePage } from '@/types';

export default function TeacherDashboard() {
  const { user } = useAuth();
  const [recentLectures, setRecentLectures] = useState<Lecture[]>([]);
  const [stats, setStats] = useState<TeacherLecturePage['summary'] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (user?.role !== 'teacher') return;
    const controller = new AbortController();
    setIsLoading(true); setError(''); setStats(null); setRecentLectures([]);
    lectureApi.getTeacherLectures({ limit: 5 }, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      setRecentLectures(response.data.data.lectures);
      setStats(response.data.data.summary);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(getErrorMessage(failure, 'Failed to load dashboard'));
    }).finally(() => { if (!controller.signal.aborted) setIsLoading(false); });
    return () => controller.abort();
  }, [user?.id, user?.role, attempt]);

  if (!user || user.role !== 'teacher') return <div>Access denied</div>;
  const count = (value?: number) => isLoading ? '…' : error ? 'Unavailable' : value ?? 'Unavailable';
  const statusColor = (status: string) => status === 'active' ? 'text-purple-300 bg-purple-900/40' :
    status === 'completed' ? 'text-green-300 bg-green-900/40' : 'text-blue-300 bg-blue-900/40';

  return (
    <div className="min-h-screen bg-black text-white">
      <Navigation />
      <div id="main-content" tabIndex={-1} className="max-w-7xl mx-auto p-6 min-w-0">
        <div className="flex flex-wrap gap-4 items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-bold mb-1">Welcome back 👋 {user.name}</h1>
            <p className="text-gray-400">Manage your lectures and track student progress</p>
          </div>
          <Link href="/teacher/create-lecture" className="inline-flex items-center rounded-md bg-purple-600 hover:bg-purple-700 px-4 py-2">
            <Plus className="w-4 h-4 mr-2" /> New Lecture
          </Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <section aria-label="Total lectures" className="bg-gray-900 rounded-xl p-6 border border-gray-800">
            <div className="flex items-center gap-3 text-gray-400 text-sm mb-4"><BookOpen className="w-4 h-4 text-purple-400" />Total Lectures</div>
            <p className="text-2xl font-bold">{count(stats?.totalLectures)}</p>
          </section>
          <section aria-label="Active sessions" className="bg-gray-900 rounded-xl p-6 border border-gray-800">
            <div className="flex items-center gap-3 text-gray-400 text-sm mb-4"><Calendar className="w-4 h-4 text-green-400" />Active Sessions</div>
            <p className="text-2xl font-bold">{count(stats?.activeSessions)}</p>
          </section>
          <section aria-label="Department" className="bg-gray-900 rounded-xl p-6 border border-gray-800">
            <div className="flex items-center gap-3 text-gray-400 text-sm mb-4"><BarChart3 className="w-4 h-4 text-purple-400" />Department</div>
            <p className="text-2xl font-bold">{user.department}</p>
          </section>
        </div>
        {error && <div className="mb-6 rounded border border-red-700 p-4">
          <p role="alert">{error}</p><Button onClick={() => setAttempt(value => value + 1)} className="mt-3">Retry dashboard</Button>
        </div>}
        <div className="bg-gray-900 rounded-xl border border-gray-800 min-w-0">
          <div className="flex flex-wrap gap-3 items-center justify-between p-6 border-b border-gray-800">
            <h2 className="text-lg font-semibold">Recent Lectures</h2>
            <Link href="/teacher/lectures" className="text-purple-300 hover:underline text-sm">View all</Link>
          </div>
          {isLoading ? <p role="status" className="text-center py-6 text-gray-400">Loading lectures…</p> : error ? null :
            recentLectures.length === 0 ? <p className="text-center p-8 text-gray-400">No lectures yet. <Link href="/teacher/create-lecture" className="text-purple-300 underline">Create your first lecture</Link></p> : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="border-b border-gray-800"><tr>
                    {['Lecture', 'Status', 'Attendance', 'Actions'].map(label => <th key={label} className="text-left py-3 px-6 text-gray-400 text-sm font-medium">{label}</th>)}
                  </tr></thead>
                  <tbody>{recentLectures.map(lecture => <tr key={lecture._id} className="border-b border-gray-800/50">
                    <td className="py-4 px-6"><p className="font-medium mb-1">{lecture.subject}</p><p className="text-sm text-gray-400">{lecture.lectureName} • {lecture.class}-{lecture.section}</p></td>
                    <td className="py-4 px-6"><span className={`px-3 py-1 rounded-full text-xs ${statusColor(lecture.status)}`}>{lecture.status}</span></td>
                    <td className="py-4 px-6 text-sm text-gray-300">{lecture.attendancePercentage == null ? 'Unknown' : `${lecture.attendancePercentage}%`}</td>
                    <td className="py-4 px-6"><Link href={`/teacher/attendance/${lecture._id}`} aria-label={`Attendance for ${lecture.lectureName}`} className="text-purple-300 underline">Attendance</Link></td>
                  </tr>)}</tbody>
                </table>
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
