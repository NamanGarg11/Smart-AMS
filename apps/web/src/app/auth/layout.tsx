import type { Metadata } from 'next';

// Private and authentication HTML must not enter the shared route cache.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function PrivateLayout({ children }: { children: React.ReactNode }) {
  return <div id="main-content" tabIndex={-1}>{children}</div>;
}
