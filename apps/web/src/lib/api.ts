import type { components, operations } from '../../../../packages/contracts/src/api';
import axios, { AxiosError, CanceledError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import type { RegistrationInput, LoginInput, LectureInput, LectureUpdateInput, TeacherLectureQuery, StudentLectureQuery, StudentAttendanceQuery, AttendanceReportQuery, AttendanceAuditQuery, AttendanceCorrectionInput, AttendanceMarkInput } from '@/types';

type QRStartResponse = operations['startQRSession']['responses'][200]['content']['application/json'];
type QRRefreshResponse = operations['refreshQRToken']['responses'][200]['content']['application/json'];
type QRStatusResponse = operations['getQRStatus']['responses'][200]['content']['application/json'];
type QRStopResponse = operations['stopQR']['responses'][200]['content']['application/json'];

const requestLimitMs = 10000;

// One client budget includes CSRF preparation and the dispatched HTTP request.
export const api = axios.create({
  baseURL: '', // Same-origin /api; backend routing belongs to the server/ingress.
  withCredentials: true,
  timeout: requestLimitMs,
  timeoutErrorMessage: 'Request timed out. Check the result before retrying.',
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
    const pending = api.get<components['schemas']['CsrfResponse']>('/api/auth/csrf').then(response => {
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

function csrfWithinBudget(config: InternalAxiosRequestConfig, budget: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const signal = config.signal;
    let settled = false;
    const finish = (settle: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', cancel);
      settle();
    };
    const cancel = () => finish(() => reject(new CanceledError('Request cancelled', config)));
    const timer = setTimeout(() => finish(() => reject(new AxiosError('Session verification timed out. Please retry.', 'ECONNABORTED', config))), budget);
    signal?.addEventListener?.('abort', cancel);
    if (signal?.aborted) { cancel(); return; }
    // Each caller can stop waiting without cancelling another caller's bootstrap.
    getCsrf().then(token => finish(() => resolve(token)), failure => finish(() => reject(failure)));
  });
}

api.interceptors.request.use(async config => {
  const started = performance.now();
  const requested = config.timeout ?? requestLimitMs;
  const budget = Number.isFinite(requested) && requested > 0 ? Math.min(requested, requestLimitMs) : requestLimitMs;
  config.timeout = budget;
  if (config.signal?.aborted) throw new CanceledError('Request cancelled', config);
  const generation = authGeneration;
  if (!['get', 'head', 'options'].includes(config.method || 'get')) config.headers['X-CSRF-Token'] = await csrfWithinBudget(config, budget);
  if (generation !== authGeneration) throw new Error('Session changed. Review before retrying.');
  const remaining = budget - (performance.now() - started);
  if (remaining <= 0) throw new AxiosError('Request timed out before it could be sent. Please retry.', 'ECONNABORTED', config);
  config.timeout = Math.max(1, Math.ceil(remaining));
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
  register: (userData: RegistrationInput) => api.post<components['schemas']['RegistrationResponse'], AxiosResponse<components['schemas']['RegistrationResponse']>, RegistrationInput>('/api/auth/register', userData),
  login: (credentials: LoginInput) => api.post<components['schemas']['LoginResponse'], AxiosResponse<components['schemas']['LoginResponse']>, LoginInput>('/api/auth/login', credentials),
  getProfile: (signal?: AbortSignal) => api.get<components['schemas']['ProfileResponse']>('/api/auth/profile', { signal }),
  logout: () => api.post<components['schemas']['LogoutResponse']>('/api/auth/logout'),
  logoutAll: () => api.post<components['schemas']['LogoutAllResponse']>('/api/auth/logout-all'),
  getSessions: (page = 1, signal?: AbortSignal) => api.get<components['schemas']['SessionListResponse']>('/api/auth/sessions', { params: { page, limit: 20 }, signal }),
  revokeSession: (id: string) => api.delete<components['schemas']['RevokeSessionResponse']>(`/api/auth/sessions/${id}`),
};

// Lecture API
export const lectureApi = {
  create: (lectureData: LectureInput, signal?: AbortSignal) => api.post<components['schemas']['LectureCreatedResponse'], AxiosResponse<components['schemas']['LectureCreatedResponse']>, LectureInput>('/api/lectures', lectureData, { signal, timeout: 10000 }),
  getTeacherLectures: (params?: TeacherLectureQuery, signal?: AbortSignal) => api.get<components['schemas']['TeacherLecturesResponse']>('/api/lectures', { params, signal, timeout: 10000 }),
  getStudentLectures: (params?: StudentLectureQuery, signal?: AbortSignal) => api.get<components['schemas']['StudentLecturesResponse']>('/api/lectures/student', { params, signal, timeout: 10000 }),
  getLecture: (id: string, signal?: AbortSignal) => api.get<components['schemas']['LectureResponse']>(`/api/lectures/${id}`, { signal }),
  startQR: (id: string, signal?: AbortSignal) => api.post<QRStartResponse>(`/api/lectures/${id}/start-qr`, undefined, { signal, timeout: 10000 }),
  update: (id: string, data: LectureUpdateInput) => api.put<components['schemas']['LectureUpdatedResponse'], AxiosResponse<components['schemas']['LectureUpdatedResponse']>, LectureUpdateInput>(`/api/lectures/${id}`, data),
  delete: (id: string) => api.delete<components['schemas']['LectureDeletedResponse']>(`/api/lectures/${id}`),
};

// Attendance API
export const attendanceApi = {
  getPlanner: (params: operations['getAttendancePlanner']['parameters']['query'], signal?: AbortSignal) => api.get<operations['getAttendancePlanner']['responses'][200]['content']['application/json']>('/api/attendance/planner', { params, signal }),
  mark: (qrData: AttendanceMarkInput['qrData'], signal?: AbortSignal) =>
    api.post<operations['markAttendance']['responses'][200]['content']['application/json'], AxiosResponse<operations['markAttendance']['responses'][200]['content']['application/json']>, AttendanceMarkInput>('/api/attendance/mark', { qrData }, { signal, timeout: 10000 }),
  getStudentHistory: (params?: StudentAttendanceQuery, signal?: AbortSignal) => api.get<components['schemas']['StudentAttendanceResponse']>('/api/attendance/student', { params, signal }),
  getLectureAttendance: (lectureId: string, signal?: AbortSignal) => api.get<components['schemas']['LectureAttendanceResponse']>(`/api/attendance/lecture/${lectureId}`, { signal }),
  getReport: (params?: AttendanceReportQuery, signal?: AbortSignal) => api.get<components['schemas']['AttendanceReportResponse']>('/api/attendance/report', { params, signal, timeout: 10000 }),
  correct: (lectureId: string, studentId: string, data: AttendanceCorrectionInput, signal?: AbortSignal) =>
    api.put<operations['correctAttendance']['responses'][200]['content']['application/json']>(`/api/attendance/lecture/${lectureId}/student/${studentId}/override`, data, { signal }),
  getAudit: (lectureId: string, studentId: string, params?: AttendanceAuditQuery, signal?: AbortSignal) =>
    api.get<operations['getAttendanceAudit']['responses'][200]['content']['application/json']>(`/api/attendance/lecture/${lectureId}/student/${studentId}/audit`, { params, signal }),
};

// QR API
export const qrApi = {
  refresh: (sessionId: string, signal?: AbortSignal) => api.post<QRRefreshResponse>(`/api/qr/refresh/${sessionId}`, undefined, { signal, timeout: 10000 }),
  stop: (sessionId: string, signal?: AbortSignal) => api.post<QRStopResponse>(`/api/qr/stop/${sessionId}`, undefined, { signal, timeout: 10000 }),
  getStatus: (sessionId: string, signal?: AbortSignal) => api.get<QRStatusResponse>(`/api/qr/status/${sessionId}`, { signal, timeout: 10000 }),
};
