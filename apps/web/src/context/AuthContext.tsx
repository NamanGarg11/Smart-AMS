'use client';
import { getErrorMessage } from '@/lib/errors';
import axios from 'axios';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { User, RegistrationInput } from '@/types';
import { authApi } from '@/lib/api';
import { toast } from 'sonner';

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  authError: string;
  login: (email: string, password: string) => Promise<User | null>;
  register: (userData: RegistrationInput) => Promise<User | null>;
  logout: () => Promise<boolean>;
  refreshSession: () => Promise<void>;
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const checking = useRef<AbortController | null>(null);
  const mutating = useRef(false);
  const pathname = usePathname();
  const privatePage = ['/student', '/teacher', '/account'].some(prefix => pathname === prefix || pathname.startsWith(prefix + '/'));

  const checkAuth = useCallback(async () => {
    if (mutating.current) return;
    checking.current?.abort();
    const controller = new AbortController();
    checking.current = controller;
    try {
      const response = await authApi.getProfile(controller.signal);
      if (!controller.signal.aborted) { setUser(response.data.data.user); setAuthError(''); }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (axios.isAxiosError(failure) && failure.response?.status === 401) { setUser(null); setAuthError(''); }
      else setAuthError(getErrorMessage(failure, 'Session service temporarily unavailable. Please retry.'));
    } finally { if (!controller.signal.aborted) setIsLoading(false); }
  }, []);

  useEffect(() => {
    // Coordinated cutover: retire old stored bearer credentials without reading them.
    localStorage.removeItem('token');
    void checkAuth();
    const refresh = () => { if (document.visibilityState === 'visible') void checkAuth(); };
    const invalid = () => { checking.current?.abort(); setUser(null); setAuthError(''); setIsLoading(false); };
    window.addEventListener('focus', refresh);
    window.addEventListener('attendance-session-invalid', invalid);
    window.addEventListener('attendance-session-ended', invalid);
    document.addEventListener('visibilitychange', refresh);
    return () => { checking.current?.abort(); window.removeEventListener('focus', refresh); window.removeEventListener('attendance-session-invalid', invalid); window.removeEventListener('attendance-session-ended', invalid); document.removeEventListener('visibilitychange', refresh); };
  }, [checkAuth]);

  const signIn = async (request: () => ReturnType<typeof authApi.login> | ReturnType<typeof authApi.register>, registration: boolean) => {
    if (mutating.current) return null;
    checking.current?.abort(); mutating.current = true; setAuthError('');
    try {
      const response = await request();
      const next = response.data.data.user;
      setUser(next); setAuthError(''); toast.success(registration ? 'Registration successful' : 'Signed in');
      return next;
    } catch (failure) {
      const message = getErrorMessage(failure, 'Unable to sign in. Please try again.');
      setAuthError(message); toast.error(message); return null;
    } finally { mutating.current = false; setIsLoading(false); }
  };
  const logout = async () => {
    if (mutating.current) return false;
    checking.current?.abort(); mutating.current = true;
    try {
      await authApi.logout(); checking.current?.abort(); setUser(null); setAuthError('');
      toast.success('Signed out'); return true;
    } catch (failure) {
      setAuthError(getErrorMessage(failure, 'Sign-out could not be confirmed. Retry when the service is available.'));
      return false;
    } finally { mutating.current = false; setIsLoading(false); }
  };

  let content = children;
  if (privatePage && isLoading) content = <main id="main-content" tabIndex={-1} role="status" className="p-8 text-center">Checking your session…</main>;
  else if (privatePage && !user) content = <main id="main-content" tabIndex={-1} className="mx-auto max-w-xl p-8 text-center">
    {authError ? <><p role="alert">{authError}</p><button type="button" onClick={() => void checkAuth()} className="mt-4 min-h-11 rounded-md bg-blue-700 px-4 text-white focus-visible:outline-2 focus-visible:outline-blue-400">Retry session</button></> :
      <><p className="mb-4">Sign in to continue. Previous bearer-token sessions have been retired.</p><Link href="/auth/login" className="text-blue-400 underline">Sign in</Link></>}
  </main>;
  else if (privatePage && user && authError) content = <><div role="alert" className="border-b border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">{authError} <button type="button" onClick={() => void checkAuth()} className="ml-2 underline">Retry session</button></div>{children}</>;

  return <AuthContext.Provider value={{ user, isLoading, authError,
    login: (email, password) => signIn(() => authApi.login({ email, password }), false), register: data => signIn(() => authApi.register(data), true), logout, refreshSession: checkAuth }}>
    {content}
  </AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
