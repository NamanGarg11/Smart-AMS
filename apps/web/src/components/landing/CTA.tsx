import Link from 'next/link';

export default function CTA() {
  return <section className="mx-auto max-w-6xl px-6 py-16 text-center">
    <div className="rounded-2xl border border-purple-400/20 bg-purple-950/20 px-8 py-12">
      <h2 className="mb-4 text-3xl font-bold">Open your attendance dashboard</h2>
      <p className="mx-auto mb-8 max-w-xl leading-relaxed text-gray-300">Sign in with your account to view the attendance tools available to your role.</p>
      <Link href="/auth/login" className="inline-block rounded-lg bg-purple-600 px-8 py-3 font-semibold text-white hover:bg-purple-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-purple-400">Sign in</Link>
    </div>
  </section>;
}
