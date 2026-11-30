import Link from 'next/link';

export default function Footer() {
  return <footer className="border-t border-white/10 bg-black px-6 py-12">
    <div className="mx-auto flex max-w-6xl flex-col justify-between gap-8 md:flex-row">
      <div className="max-w-md"><Link href="/" className="text-xl font-bold text-white">Smart Attendance</Link><p className="mt-4 text-sm leading-relaxed text-gray-400">QR lecture attendance, history and reports for teachers and students.</p></div>
      <nav aria-label="Footer navigation" className="flex flex-wrap items-start gap-x-7 gap-y-4 text-sm text-gray-300">
        <Link href="/#features" className="hover:text-purple-300">Features</Link>
        <Link href="/#how-it-works" className="hover:text-purple-300">How it works</Link>
        <Link href="/#faq" className="hover:text-purple-300">Questions</Link>
        <Link href="/about" className="hover:text-purple-300">About</Link>
        <Link href="/auth/login" className="hover:text-purple-300">Sign in</Link>
      </nav>
    </div>
  </footer>;
}
