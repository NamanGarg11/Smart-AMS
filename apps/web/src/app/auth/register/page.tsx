'use client';
import type { RegistrationInput } from '@/types';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

export default function RegisterPage() {
  const [formData, setFormData] = useState<RegistrationInput & { confirmPassword: string }>({
    name: '',
    email: '',
    employeeId: '',
    password: '',
    confirmPassword: '',
    role: 'student',
    department: '',
    class: '',
    section: ''
  });
  const [isLoading, setIsLoading] = useState(false);
  const { register, authError } = useAuth();
  const submitting = useRef(false);
  const [validationError, setValidationError] = useState('');
  const [invalidField, setInvalidField] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const error = validationError || authError;
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  const router = useRouter();

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setValidationError(''); setInvalidField('');
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (submitting.current) return;
    if (formData.password !== formData.confirmPassword) {
      setValidationError('Passwords do not match. Re-enter the confirmation password.');
      setInvalidField('confirmPassword');
      return;
    }

    if (new TextEncoder().encode(formData.password).length > 72) {
      setValidationError('Password must not exceed 72 UTF-8 bytes. Non-ASCII characters may use more than one byte.');
      setInvalidField('password');
      return;
    }
    submitting.current = true;
    setValidationError(''); setInvalidField('');
    setIsLoading(true);
    
    const userData = {
      name: formData.name,
      email: formData.email,
      employeeId: formData.employeeId,
      password: formData.password,
      department: formData.department
    };

    const registration: RegistrationInput = formData.role === 'student'
      ? { ...userData, role: formData.role, class: formData.class, section: formData.section }
      : { ...userData, role: formData.role };

    try {
      const success = await register(registration);
      if (success) router.replace(success.role === 'teacher' ? '/teacher/dashboard' : '/student/dashboard');
    } finally { submitting.current = false; setIsLoading(false); }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <h1 className="mt-6 text-center text-3xl font-extrabold text-gray-900">
          Create your account
        </h1>
        <p className="mt-2 text-center text-sm text-gray-600">
          Students can register here. Teachers: contact your institution for an account.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-4 shadow sm:rounded-lg sm:px-10">
          <form onSubmit={handleSubmit} aria-busy={isLoading} aria-describedby={error ? 'register-error' : undefined} className="space-y-6">
            {error && <div id="register-error" ref={errorRef} tabIndex={-1} role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">
              {error}{!validationError && ' Registration may have completed. Try signing in to check your account before explicitly retrying.'}
            </div>}
            {isLoading && <p role="status" className="text-sm text-gray-700">Creating account… Please wait for confirmation.</p>}
            <div>
              <label htmlFor="register-role" className="block text-sm font-medium text-gray-700">Role</label>
              <select
                id="register-role"
                name="role"
                value={formData.role}
                onChange={handleChange}
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
              >
                <option value="student">Student</option>
                <option value="teacher" disabled>Teacher — institution-managed</option>
              </select>
            </div>

            <div>
              <label htmlFor="register-name" className="block text-sm font-medium text-gray-700">Full Name</label>
              <input
                type="text"
                id="register-name"
                name="name"
                minLength={2} maxLength={50} pattern="[a-zA-Z\s]+" autoComplete="name" aria-describedby="register-name-help"
                required
                value={formData.name}
                onChange={handleChange}
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                placeholder="Enter your full name"
              />
              <p id="register-name-help" className="mt-1 text-xs text-gray-600">2–50 characters; letters and spaces only.</p>
            </div>

            <div>
              <label htmlFor="register-email" className="block text-sm font-medium text-gray-700">Email</label>
              <input
                type="email"
                id="register-email"
                name="email"
                maxLength={254} autoComplete="username"
                required
                value={formData.email}
                onChange={handleChange}
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                placeholder="Enter your email"
              />
            </div>

            <div>
              <label htmlFor="register-employeeId" className="block text-sm font-medium text-gray-700">
                {formData.role === 'teacher' ? 'Teacher ID' : 'Student ID'}
              </label>
              <input
                type="text"
                id="register-employeeId"
                name="employeeId"
                minLength={3} maxLength={20} pattern="[a-zA-Z0-9]+" aria-describedby="register-id-help"
                required
                value={formData.employeeId}
                onChange={handleChange}
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                placeholder="Enter your ID"
              />
              <p id="register-id-help" className="mt-1 text-xs text-gray-600">3–20 letters or numbers.</p>
            </div>

            <div>
              <label htmlFor="register-department" className="block text-sm font-medium text-gray-700">Department</label>
              <input
                type="text"
                id="register-department"
                name="department"
                minLength={2} maxLength={50}
                required
                value={formData.department}
                onChange={handleChange}
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                placeholder="e.g., Computer Science"
              />
            </div>

            {formData.role === 'student' && (
              <>
                <div>
                  <label htmlFor="register-class" className="block text-sm font-medium text-gray-700">Class</label>
                  <input
                    type="text"
                    id="register-class"
                    name="class"
                    minLength={1} maxLength={100}
                    required
                    value={formData.class}
                    onChange={handleChange}
                    className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                    placeholder="e.g., CSE-4A"
                  />
                </div>

                <div>
                  <label htmlFor="register-section" className="block text-sm font-medium text-gray-700">Section</label>
                  <input
                    type="text"
                    id="register-section"
                    name="section"
                    minLength={1} maxLength={50}
                    required
                    value={formData.section}
                    onChange={handleChange}
                    className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                    placeholder="e.g., A"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="register-password" className="block text-sm font-medium text-gray-700">Password</label>
              <input
                type="password"
                id="register-password"
                name="password"
                minLength={6} pattern="(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).*" autoComplete="new-password"
                aria-invalid={invalidField === 'password'} aria-describedby={invalidField === 'password' ? 'register-password-help register-error' : 'register-password-help'}
                required
                value={formData.password}
                onChange={handleChange}
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                placeholder="Enter password"
              />
              <p id="register-password-help" className="mt-1 text-xs text-gray-600">Use at least 6 characters, including an uppercase letter, a lowercase letter and a number. Maximum 72 UTF-8 bytes; some characters use multiple bytes.</p>
            </div>

            <div>
              <label htmlFor="register-confirmPassword" className="block text-sm font-medium text-gray-700">Confirm Password</label>
              <input
                type="password"
                id="register-confirmPassword"
                name="confirmPassword"
                minLength={6} autoComplete="new-password" aria-invalid={invalidField === 'confirmPassword'}
                aria-describedby={invalidField === 'confirmPassword' ? 'register-error' : 'register-password-help'}
                required
                value={formData.confirmPassword}
                onChange={handleChange}
                className="mt-1 block w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-blue-500 focus:border-blue-500"
                placeholder="Confirm password"
              />
            </div>

            <Button
              type="submit"
              disabled={isLoading}
              className="w-full"
            >
              {isLoading ? 'Creating account…' : 'Create Account'}
            </Button>
          </form>

          <div className="mt-6 text-center">
            <span className="text-sm text-gray-600">
              Already have an account?{' '}
              <Link href="/auth/login" className="font-medium text-blue-600 hover:text-blue-500">
                Sign in here
              </Link>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
