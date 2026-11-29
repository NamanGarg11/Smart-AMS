import axios from 'axios';
import type { RegistrationInput, LectureInput, QueryParams } from '@/types';

// Create axios instance
export const api = axios.create({
  baseURL: '', // Same-origin /api; backend routing belongs to the server/ingress.
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

let csrfToken: string | null = null;
let csrfRequest: Promise<string> | null = null;
let authGeneration = 0;
const requestGenerations = new WeakMap<object, number>();

async function getCsrf() {
  if (csrfToken) return csrfToken;
  if (!csrfRequest) {
    const generation = authGeneration;
    const pending = api.get('/api/auth/csrf').then(response => {
      const token = response.data.data.csrfToken;
      if (typeof token !== 'string') throw new Error('Unable to verify this session');
      if (generation !== authGeneration) throw new Error('Session changed. Review before retrying.');
      csrfToken = token;
      return token;
    }).finally(() => { if (csrfRequest === pending) csrfRequest = null; });
    csrfRequest = pending;
  }
  return csrfRequest;
}
api.interceptors.request.use(async config => {
  const generation = authGeneration;
  if (!['get', 'head', 'options'].includes(config.method || 'get')) config.headers['X-CSRF-Token'] = await getCsrf();
  if (generation !== authGeneration) throw new Error('Session changed. Review before retrying.');
  requestGenerations.set(config, generation);
  return config;
});
api.interceptors.response.use(response => {
  if (response.config.signal?.aborted || requestGenerations.get(response.config) !== authGeneration) return response;
  const url = response.config.url;
  const signedOut = ['/api/auth/logout', '/api/auth/logout-all'].includes(url || '') || response.data?.data?.currentSessionRevoked === true;
  if (signedOut || ['/api/auth/login', '/api/auth/register'].includes(url || '')) {
    authGeneration++;
    csrfRequest = null;
    csrfToken = null;
  }
  const next = response.data?.data?.csrfToken;
  if (typeof next === 'string' || next === null) csrfToken = next;
  if (signedOut && typeof window !== 'undefined') window.dispatchEvent(new Event('attendance-session-ended'));
  return response;
}, failure => {
  if (!failure.config || requestGenerations.get(failure.config) !== authGeneration) return Promise.reject(failure);
  if (failure.response?.data?.code === 'CSRF_INVALID' || failure.response?.status === 401) csrfToken = null;
  if (failure.response?.status === 401 && typeof window !== 'undefined' &&
      !['/api/auth/login', '/api/auth/register'].includes(failure.config?.url)) {
    authGeneration++; csrfRequest = null;
    window.dispatchEvent(new Event('attendance-session-invalid'));
  }
  // Never replay uncertain mutations or clear cookies on network/503 failures.
  return Promise.reject(failure);
});

// Auth API
export const authApi = {
  register: (userData: RegistrationInput) => api.post('/api/auth/register', userData),
  login: (credentials: { email: string; password: string }) => api.post('/api/auth/login', credentials),
  getProfile: (signal?: AbortSignal) => api.get('/api/auth/profile', { signal }),
  logout: () => api.post('/api/auth/logout'),
  logoutAll: () => api.post('/api/auth/logout-all'),
  getSessions: (page = 1, signal?: AbortSignal) => api.get('/api/auth/sessions', { params: { page, limit: 20 }, signal }),
  revokeSession: (id: string) => api.delete(`/api/auth/sessions/${id}`),
};

// Lecture API
export const lectureApi = {
  create: (lectureData: LectureInput) => api.post('/api/lectures', lectureData),
  getTeacherLectures: (params?: QueryParams, signal?: AbortSignal) => api.get('/api/lectures', { params, signal, timeout: 10000 }),
  getStudentLectures: (params?: QueryParams, signal?: AbortSignal) => api.get('/api/lectures/student', { params, signal, timeout: 10000 }),
  getLecture: (id: string) => api.get(`/api/lectures/${id}`),
  startQR: (id: string, signal?: AbortSignal) => api.post(`/api/lectures/${id}/start-qr`, undefined, { signal, timeout: 10000 }),
  update: (id: string, data: Partial<LectureInput>) => api.put(`/api/lectures/${id}`, data),
  delete: (id: string) => api.delete(`/api/lectures/${id}`),
};

// Attendance API
export const attendanceApi = {
  getPlanner: (params: QueryParams, signal?: AbortSignal) => api.get('/api/attendance/planner', { params, signal }),
  mark: (qrData: string, signal?: AbortSignal) => api.post('/api/attendance/mark', { qrData }, { signal, timeout: 10000 }),
  getStudentHistory: (params?: QueryParams, signal?: AbortSignal) => api.get('/api/attendance/student', { params, signal }),
  getLectureAttendance: (lectureId: string) => api.get(`/api/attendance/lecture/${lectureId}`),
  getReport: (params?: QueryParams, signal?: AbortSignal) => api.get('/api/attendance/report', { params, signal, timeout: 10000 }),
  correct: (lectureId: string, studentId: string, data: { status: 'present' | 'late' | 'absent'; reason: string; expectedRevision: number | null }, signal?: AbortSignal) =>
    api.put(`/api/attendance/lecture/${lectureId}/student/${studentId}/override`, data, { signal }),
  getAudit: (lectureId: string, studentId: string, params?: QueryParams, signal?: AbortSignal) =>
    api.get(`/api/attendance/lecture/${lectureId}/student/${studentId}/audit`, { params, signal }),
};

// QR API
export const qrApi = {
  refresh: (sessionId: string, signal?: AbortSignal) => api.post(`/api/qr/refresh/${sessionId}`, undefined, { signal, timeout: 10000 }),
  stop: (sessionId: string, signal?: AbortSignal) => api.post(`/api/qr/stop/${sessionId}`, undefined, { signal, timeout: 10000 }),
  getStatus: (sessionId: string, signal?: AbortSignal) => api.get(`/api/qr/status/${sessionId}`, { signal, timeout: 10000 }),
};
