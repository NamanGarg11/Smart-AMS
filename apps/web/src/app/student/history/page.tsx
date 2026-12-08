'use client';
import { useAuth } from '@/context/AuthContext';
import { Navigation } from '@/components/layout/Navigation';
import { useEffect, useState } from 'react';
import { attendanceApi } from '@/lib/api';
import type { AttendanceRecord, StudentAttendancePage } from '@/types';
import { ReportCoverageNotice } from '@/components/student/ReportCoverageNotice';
import { getErrorMessage } from '@/lib/errors';

export default function AttendanceHistoryPage() {
  const { user } = useAuth();
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [stats, setStats] = useState<Partial<StudentAttendancePage['statistics']>>({});
  const [unknownHistory, setUnknownHistory] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ current: 1, pages: 0, total: 0 });
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user || user.role !== 'student') return;
    const controller = new AbortController();
    setIsLoading(true); setError('');
    attendanceApi.getStudentHistory({ page, limit: 20 }, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      setAttendance(response.data.data.attendance);
      setStats(response.data.data.statistics);
      setPagination(response.data.data.pagination);
      setUnknownHistory(Boolean(response.data.data.coverage?.hasUnknownHistory));
    }).catch(failure => {
      if (!controller.signal.aborted) setError(getErrorMessage(failure, 'Unable to load attendance history'));
    }).finally(() => { if (!controller.signal.aborted) setIsLoading(false); });
    return () => controller.abort();
  }, [user, page, retry]);

  if (!user || user.role !== 'student') {
    return <div>Access denied</div>;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Navigation />
      
      <div id="main-content" tabIndex={-1} className="max-w-7xl mx-auto py-6 sm:px-6 lg:px-8">
        <div className="px-4 py-6 sm:px-0">
          <div className="mb-8">
            <h1 className="text-3xl font-bold text-gray-900">Attendance History</h1>
            <p className="mt-2 text-gray-600">
              View your complete attendance record and statistics
            </p>
          </div>

          <ReportCoverageNotice unknown={unknownHistory} />
          {/* Stats Overview */}
          {!isLoading && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
              <div className="bg-white p-6 rounded-lg shadow">
                <div className="text-2xl font-bold text-blue-600">{stats.totalClasses || 0}</div>
                <div className="text-gray-600">Completed eligible lectures</div>
              </div>
              <div className="bg-white p-6 rounded-lg shadow">
                <div className="text-2xl font-bold text-green-600">{stats.attendedClasses || 0}</div>
                <div className="text-gray-600">Attended (present + late)</div>
              </div>
              <div className="bg-white p-6 rounded-lg shadow">
                <div className="text-2xl font-bold text-red-600">{stats.absentClasses || 0}</div>
                <div className="text-gray-600">Absent</div>
              </div>
              <div className="bg-white p-6 rounded-lg shadow">
                <div className="text-2xl font-bold text-purple-600">{stats.attendancePercentage || 0}%</div>
                <div className="text-gray-600">Attendance Rate</div>
              </div>
            </div>
          )}

          {/* Attendance Records */}
          <div className="bg-white shadow rounded-lg">
            <div className="px-4 py-5 sm:p-6">
              <h3 className="text-lg font-medium text-gray-900 mb-4">Attendance Records</h3>
              
              {isLoading ? (
                <div className="text-center py-8">Loading...</div>
              ) : error ? (
                <div className="py-4">
                  <p role="alert" className="mb-3 text-red-700">{error}</p>
                  <button type="button" onClick={() => setRetry(value => value + 1)} className="min-h-11 rounded-md border border-gray-500 px-4 text-gray-900 focus-visible:outline-2 focus-visible:outline-blue-600">Retry history</button>
                </div>
              ) : attendance.length === 0 ? (
                <div className="text-center py-8 text-gray-500">
                  No attendance records found
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Lecture
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Teacher
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Date & Time
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                      {attendance.map((record) => (
                        <tr key={record._id} className="hover:bg-gray-50">
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="text-sm font-medium text-gray-900">{record.lectureName}</div>
                            <div className="text-sm text-gray-500">{record.class}-{record.section}</div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="text-sm text-gray-900">{record.teacherName}</div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="text-sm text-gray-900">{record.markedAt ? new Date(record.markedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'Not recorded'}</div>
                            <div className="text-sm text-gray-500">{record.markedAt ? `${new Date(record.markedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST` : ''}</div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <span className={`px-2 py-1 text-xs rounded-full ${
                              record.status === 'present' ? 'bg-green-100 text-green-800' :
                              record.status === 'late' ? 'bg-yellow-100 text-yellow-800' :
                              'bg-red-100 text-red-800'
                            }`}>
                              {record.status?.toUpperCase() ?? 'UNKNOWN'}
                            </span>
                            {record.lastCorrectedAt && <p className="mt-1 text-xs text-gray-600">Teacher updated · Contact your lecture teacher to review a disputed result.</p>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {pagination.pages > 0 && <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-700">
                <p>Page {pagination.current} of {pagination.pages} · {pagination.total} records</p>
                <div className="flex gap-2">
                  <button type="button" disabled={isLoading || page <= 1} onClick={() => setPage(value => value - 1)} className="min-h-11 rounded-md border border-gray-400 px-3 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-blue-600">Previous page</button>
                  <button type="button" disabled={isLoading || page >= pagination.pages} onClick={() => setPage(value => value + 1)} className="min-h-11 rounded-md border border-gray-400 px-3 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-blue-600">Next page</button>
                </div>
              </div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
