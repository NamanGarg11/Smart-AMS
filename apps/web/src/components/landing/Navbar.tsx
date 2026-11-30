import Link from 'next/link';
import { GraduationCap } from 'lucide-react';
import MobileMenu from './MobileMenu';

const links = [{ href: '/#features', label: 'Features' }, { href: '/#how-it-works', label: 'How it works' }, { href: '/about', label: 'About' }];

export default function Navbar() {
  // On mobile, the header scrolls with the document so native anchor selection
  // also leaves the target clear when JavaScript is unavailable.
  return <header className="absolute top-0 md:fixed z-50 w-full border-b border-white/10 bg-background/95 backdrop-blur-md">
    <nav aria-label="Main navigation" className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6">
      <Link href="/" className="flex items-center gap-1.5 whitespace-nowrap text-sm font-bold text-white min-[360px]:text-base sm:text-xl"><GraduationCap aria-hidden="true" className="h-5 w-5 shrink-0 text-purple-400" /><span>Smart Attendance</span></Link>
      <div className="hidden items-center gap-6 md:flex">{links.map(link => <Link key={link.href} href={link.href} className="py-3 text-sm text-gray-300 hover:text-purple-300">{link.label}</Link>)}</div>
      <div className="flex shrink-0 items-center gap-2">
        <Link href="/auth/login" className="whitespace-nowrap rounded-full border border-purple-400/40 px-3 py-2 text-sm font-semibold text-purple-300 hover:bg-purple-950/40">Sign in</Link>
        <MobileMenu>{links.map(link => <Link key={link.href} href={link.href} className="block py-3 text-gray-200 hover:text-purple-300">{link.label}</Link>)}</MobileMenu>
      </div>
    </nav>
  </header>;
}
