'use client';
import { getErrorMessage } from '@/lib/errors';
import { useAuth } from '@/context/AuthContext';
import { Navigation } from '@/components/layout/Navigation';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { lectureApi } from '@/lib/api';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { attendanceDay } from '@/lib/dates';
import { BookOpen, Calendar, Users, User, Building } from 'lucide-react';

export default function CreateLecturePage() {
  const { user } = useAuth();
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  const [formData, setFormData] = useState({
    lectureNumber: '',
    lectureName: '',
    subject: '',
    class: '',
    section: '',
    date: attendanceDay(),
    startTime: '',
    endTime: ''
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pending.current) return;
    const bounds = { lectureNumber: [1, 50], lectureName: [3, 100], subject: [1, 100], class: [1, 100], section: [1, 50] };
    for (const [field, [min, max]] of Object.entries(bounds)) {
      const length = formData[field as keyof typeof bounds].trim().length;
      if (length < min || length > max) { setError(`Please check the text fields: use ${min}–${max} characters for ${field}.`); return; }
    }
    if (formData.endTime <= formData.startTime) {
      setError('End time must be later than start time on the same day. Overnight lectures are not supported.');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setError('');
    setIsSubmitting(true);
    try {
      const response = await lectureApi.create(formData, controller.signal);
      if (controller.signal.aborted) return;
      if (!response.data.success) throw new Error('Lecture creation could not be confirmed');
      toast.success('✅ Lecture created successfully!');
      router.push('/teacher/lectures');
    } catch (failure: unknown) {
      if (controller.signal.aborted) return;
      const message = getErrorMessage(failure, 'Lecture creation could not be confirmed');
      setError(`${message}. Review your lectures to check whether this lecture was created before explicitly retrying. Cancelling a request does not guarantee it was undone.`);
      toast.error(message);
    } finally {
      if (!controller.signal.aborted) { pending.current = null; setIsSubmitting(false); }
    }
  };

  if (!user || user.role !== 'teacher') {
    return (
      <div className="min-h-screen bg-[#0a0b14] flex items-center justify-center">
        <div className="text-center text-red-400 p-10">
          <div className="text-6xl mb-4">🔒</div>
          <h2 className="text-xl font-semibold mb-2">Access Denied</h2>
          <p className="text-gray-400">You don&apos;t have permission to access this page.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0b14] text-gray-100">
      <Navigation />
      
      <div id="main-content" tabIndex={-1} className="max-w-6xl mx-auto py-8 px-6">
        <h1 className="mb-6 text-3xl font-bold text-white">Create New Lecture</h1>
        <div className="bg-[#1e1f36] border border-[#2a2b45] shadow-xl rounded-2xl overflow-hidden">
          <form onSubmit={handleSubmit} aria-busy={isSubmitting} aria-describedby={error ? 'lecture-error' : undefined} className="p-8 space-y-8">
            {error && <div id="lecture-error" ref={errorRef} tabIndex={-1} role="alert" className="rounded-xl border border-red-400 bg-red-950/40 p-4 text-red-200">{error}</div>}
            {isSubmitting && <p role="status" className="text-purple-200">Creating lecture… Please wait for confirmation.</p>}
            {/* Basic Information */}
            <div className="space-y-6">
              <div className="flex items-center space-x-3 mb-6">
                <div className="w-8 h-8 bg-purple-500/20 rounded-lg flex items-center justify-center">
                  <BookOpen className="w-4 h-4 text-purple-400" />
                </div>
                <h2 className="text-xl font-semibold text-white">Lecture Information</h2>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label htmlFor="lecture-lectureNumber" className="block text-sm font-medium text-gray-300">
                    Lecture Number <span aria-hidden="true" className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    id="lecture-lectureNumber"
                    name="lectureNumber"
                    minLength={1}
                    maxLength={50}
                    required
                    value={formData.lectureNumber}
                    onChange={handleChange}
                    className="w-full px-4 py-3 bg-[#141526] border border-[#2a2b45] rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500/50 text-gray-100 placeholder-gray-500 transition-all duration-200"
                    placeholder="e.g., L001, Lec-01"
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="lecture-subject" className="block text-sm font-medium text-gray-300">
                    Subject <span aria-hidden="true" className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    id="lecture-subject"
                    name="subject"
                    minLength={1}
                    maxLength={100}
                    required
                    value={formData.subject}
                    onChange={handleChange}
                    className="w-full px-4 py-3 bg-[#141526] border border-[#2a2b45] rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500/50 text-gray-100 placeholder-gray-500 transition-all duration-200"
                    placeholder="e.g., Data Structures, Machine Learning"
                  />
                </div>

                <div className="md:col-span-2 space-y-2">
                  <label htmlFor="lecture-lectureName" className="block text-sm font-medium text-gray-300">
                    Lecture Name <span aria-hidden="true" className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    id="lecture-lectureName"
                    name="lectureName"
                    minLength={3}
                    maxLength={100}
                    required
                    value={formData.lectureName}
                    onChange={handleChange}
                    className="w-full px-4 py-3 bg-[#141526] border border-[#2a2b45] rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500/50 text-gray-100 placeholder-gray-500 transition-all duration-200"
                    placeholder="e.g., Introduction to Binary Trees"
                  />
                </div>
              </div>
            </div>

            {/* Class Information */}
            <div className="space-y-6">
              <div className="flex items-center space-x-3 mb-6">
                <div className="w-8 h-8 bg-emerald-500/20 rounded-lg flex items-center justify-center">
                  <Users className="w-4 h-4 text-emerald-400" />
                </div>
                <h2 className="text-xl font-semibold text-white">Class Details</h2>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label htmlFor="lecture-class" className="block text-sm font-medium text-gray-300">
                    Year <span aria-hidden="true" className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    id="lecture-class"
                    name="class"
                    minLength={1}
                    maxLength={100}
                    required
                    value={formData.class}
                    onChange={handleChange}
                    className="w-full px-4 py-3 bg-[#141526] border border-[#2a2b45] rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500/50 text-gray-100 placeholder-gray-500 transition-all duration-200"
                    placeholder="e.g., CSE-4A, IT-3B"
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="lecture-section" className="block text-sm font-medium text-gray-300">
                    Section <span aria-hidden="true" className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    id="lecture-section"
                    name="section"
                    minLength={1}
                    maxLength={50}
                    required
                    value={formData.section}
                    onChange={handleChange}
                    className="w-full px-4 py-3 bg-[#141526] border border-[#2a2b45] rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500/50 text-gray-100 placeholder-gray-500 transition-all duration-200"
                    placeholder="e.g., A, B, C"
                  />
                </div>
              </div>
            </div>

            {/* Schedule Information */}
            <div className="space-y-6">
              <div className="flex items-center space-x-3 mb-6">
                <div className="w-8 h-8 bg-blue-500/20 rounded-lg flex items-center justify-center">
                  <Calendar className="w-4 h-4 text-blue-400" />
                </div>
                <h2 className="text-xl font-semibold text-white">Schedule</h2>
              </div>
              
              <p id="lecture-schedule-help" className="text-sm text-gray-400">All dates and times use India Standard Time (IST). End time must be later on the same day.</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="space-y-2">
                  <label htmlFor="lecture-date" className="block text-sm font-medium text-gray-300">
                    Date <span aria-hidden="true" className="text-red-400">*</span>
                  </label>
                  <input
                    type="date"
                    id="lecture-date"
                    aria-describedby="lecture-schedule-help"
                    name="date"
                    required
                    value={formData.date}
                    onChange={handleChange}
                    className="w-full px-4 py-3 bg-[#141526] border border-[#2a2b45] rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500/50 text-gray-100 transition-all duration-200"
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="lecture-startTime" className="block text-sm font-medium text-gray-300">
                    Start Time <span aria-hidden="true" className="text-red-400">*</span>
                  </label>
                  <input
                    type="time"
                    id="lecture-startTime"
                    aria-describedby="lecture-schedule-help"
                    name="startTime"
                    required
                    value={formData.startTime}
                    onChange={handleChange}
                    className="w-full px-4 py-3 bg-[#141526] border border-[#2a2b45] rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500/50 text-gray-100 transition-all duration-200"
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="lecture-endTime" className="block text-sm font-medium text-gray-300">
                    End Time <span aria-hidden="true" className="text-red-400">*</span>
                  </label>
                  <input
                    type="time"
                    id="lecture-endTime"
                    aria-describedby="lecture-schedule-help"
                    name="endTime"
                    required
                    value={formData.endTime}
                    onChange={handleChange}
                    className="w-full px-4 py-3 bg-[#141526] border border-[#2a2b45] rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500/50 text-gray-100 transition-all duration-200"
                  />
                </div>
              </div>
            </div>

            {/* Teacher Info (Auto-filled) */}
            <div className="bg-[#141526] border border-[#2a2b45] rounded-xl p-6">
              <div className="flex items-center space-x-3 mb-4">
                <div className="w-8 h-8 bg-orange-500/20 rounded-lg flex items-center justify-center">
                  <User className="w-4 h-4 text-orange-400" />
                </div>
                <h2 className="text-lg font-semibold text-white">Teacher Information</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                <div className="flex items-center space-x-2 text-gray-300">
                  <User className="w-4 h-4 text-gray-500" />
                  <span className="text-gray-400">Name:</span>
                  <span className="font-medium">{user?.name}</span>
                </div>
                <div className="flex items-center space-x-2 text-gray-300">
                  <Building className="w-4 h-4 text-gray-500" />
                  <span className="text-gray-400">Department:</span>
                  <span className="font-medium">{user?.department}</span>
                </div>
                <div className="flex items-center space-x-2 text-gray-300">
                  <span className="text-gray-400">Employee ID:</span>
                  <span className="font-medium">{user?.employeeId}</span>
                </div>
              </div>
            </div>

            {/* Submit Buttons */}
            <div className="flex justify-end space-x-4 pt-6 border-t border-[#2a2b45]">
              <Link href="/teacher/lectures">
                <Button 
                  type="button"
                  disabled={isSubmitting}
                  className="bg-[#141526] hover:bg-[#1a1b30] text-gray-300 border border-[#2a2b45] px-6 py-3 rounded-xl transition-all duration-200"
                >
                  Cancel
                </Button>
              </Link>
              <Button
                type="submit"
                disabled={isSubmitting}
                className="bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white px-8 py-3 rounded-xl font-medium transition-all duration-300 transform hover:scale-105 hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none flex items-center space-x-2"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    <span>Creating...</span>
                  </>
                ) : (
                  <>
                    <BookOpen className="w-4 h-4" />
                    <span>Create Lecture</span>
                  </>
                )}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
