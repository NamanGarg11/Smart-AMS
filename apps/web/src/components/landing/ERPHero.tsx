import Link from 'next/link';
import { QrCode, ClipboardList, BarChart3 } from 'lucide-react';

export default function AttendanceHero() {
  return <section id="main-content" tabIndex={-1} className="relative overflow-hidden bg-gradient-to-b from-purple-950/30 to-background px-6 pb-16 pt-32 text-center">
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(#a855f722_1px,transparent_1px)] [background-size:24px_24px]" />
    <div className="relative mx-auto max-w-5xl">
      <h1 className="mx-auto max-w-4xl text-4xl font-bold leading-tight tracking-tight md:text-6xl">Smart Attendance for everyday lectures</h1>
      <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-gray-300 md:text-xl">Open a lecture, share its QR code and review attendance in one place. Built around teachers, students and the records they need.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-4">
        <Link href="/auth/login" className="rounded-lg bg-purple-600 px-7 py-3 font-semibold text-white hover:bg-purple-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-purple-400">Sign in</Link>
        <Link href="/#how-it-works" className="rounded-lg border border-white/20 px-7 py-3 font-semibold hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-purple-400">See how it works</Link>
      </div>
      <div className="mx-auto mt-14 grid max-w-4xl gap-6 rounded-2xl border border-purple-400/20 bg-[#141421] p-7 text-left shadow-2xl md:grid-cols-3">
        {[{ icon: ClipboardList, title: 'Prepare the lecture', text: 'Teacher selects the cohort and creates a lecture.' }, { icon: QrCode, title: 'Take attendance', text: 'Students scan the code shown during the active session.' }, { icon: BarChart3, title: 'Review the record', text: 'Teacher reviews the roster; students check their history.' }].map(({ icon: Icon, title, text }) => <div key={title}>
          <Icon aria-hidden="true" className="mb-4 h-8 w-8 text-purple-400" />
          <h2 className="mb-2 text-lg font-semibold">{title}</h2>
          <p className="text-sm leading-relaxed text-gray-400">{text}</p>
        </div>)}
      </div>
    </div>
  </section>;
}
