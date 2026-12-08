import Navbar from '@/components/landing/Navbar';
import Features from '@/components/landing/Feature';
import CTA from '@/components/landing/CTA';
import Footer from '@/components/layout/Footer';
import { publicMetadata } from '@/lib/public-discovery';

export const metadata = publicMetadata('/about', 'About Smart Attendance', 'Learn how Smart Attendance supports QR lecture sessions, frozen rosters, attendance history, teacher reports and forecast planning, with clear workflow limits.', process.env.SITE_ORIGIN);

export default function About() {
  return <><Navbar />
    <section id="main-content" tabIndex={-1} className="mx-auto max-w-4xl px-6 pb-12 pt-32 text-center">
      <h1 className="text-4xl font-extrabold tracking-tight md:text-6xl">About Smart Attendance</h1>
      <p className="mt-7 text-xl leading-relaxed text-gray-300">Smart Attendance is a lecture attendance application for teachers and students.</p>
      <p className="mt-5 text-lg leading-relaxed text-gray-400">It brings QR sessions, frozen lecture rosters, attendance history and reports into a shared workflow. Students can also explore attendance forecasts without changing their records.</p>
    </section>
    <Features />
    <section className="mx-auto max-w-4xl px-6 py-12">
      <div className="rounded-2xl border border-purple-400/20 bg-purple-950/20 p-8 md:p-12">
        <h2 className="mb-5 text-3xl font-bold">Clear records, clear limits</h2>
        <p className="mb-4 leading-relaxed text-gray-300">A frozen roster preserves the students eligible for each lecture. Reports identify incomplete historical coverage so a partial record is not silently presented as a complete one.</p>
        <p className="mb-4 leading-relaxed text-gray-300">A time-limited QR code does not independently prove physical presence. Attendance review and institutional policy remain part of the classroom process.</p>
        <p className="leading-relaxed text-gray-300">Teacher assistance is available only when enabled by the institution, with reasons and an audit history for changes. Forecasts are planning calculations, not official eligibility decisions.</p>
      </div>
    </section>
    <CTA /><Footer />
  </>;
}
