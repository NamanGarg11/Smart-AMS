'use client';

import type { ReactNode } from 'react';

export default function MobileMenu({ children }: { children: ReactNode }) {
  return <details className="group md:hidden" onClick={event => {
    if (event.target instanceof Element && event.target.closest('a')) event.currentTarget.open = false;
  }}>
    <summary aria-label="Menu: Open navigation" className="list-none cursor-pointer rounded-md px-1 py-2 text-sm text-purple-300 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-purple-400">Menu</summary>
    <div className="absolute inset-x-0 top-full border-b border-white/10 bg-[#141421] px-6 py-4">{children}</div>
  </details>;
}
