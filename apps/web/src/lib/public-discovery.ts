import type { Metadata, MetadataRoute } from 'next';

export const socialPreview = {
  path: '/social-preview', width: 1200, height: 630,
  alt: 'Smart Attendance: rotating QR attendance, teacher reports and attendance forecasts for teachers and students.',
} as const;

// Accept only DNS names (not IP literals or local hostnames) as publication hosts.
// Server callers only. Never infer the publication origin from a request Host,
// proxy header, or NEXT_PUBLIC variable. An unset origin omits absolute URLs.
export function siteOrigin(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('SITE_ORIGIN must be an exact public HTTPS origin'); }
  const labels = url.hostname.split('.');
  if (url.protocol !== 'https:' || value !== url.origin || url.username || url.password ||
      labels.length < 2 || !labels.every(label => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) ||
      !/^[a-z]{2,}$/.test(labels.at(-1)!) ||
      ['localhost', 'local', 'internal', 'test', 'invalid'].includes(labels.at(-1)!)) {
    throw new Error('SITE_ORIGIN must be an exact public HTTPS origin');
  }
  return url.origin;
}

export function publicMetadata(path: '/' | '/about', title: string, description: string,
  configuredOrigin?: string): Metadata {
  const origin = siteOrigin(configuredOrigin);
  const images = origin ? [{ url: origin + socialPreview.path,
    width: socialPreview.width, height: socialPreview.height, alt: socialPreview.alt }] : undefined;
  return {
    title, description, robots: { index: true, follow: true },
    ...(origin ? { alternates: { canonical: origin + path } } : {}),
    openGraph: { type: 'website', title, description, siteName: 'Smart Attendance',
      ...(origin ? { url: origin + path, images } : {}) },
    twitter: { card: origin ? 'summary_large_image' : 'summary', title, description,
      ...(origin ? { images } : {}) },
  };
}

export function publicSitemap(configuredOrigin?: string): MetadataRoute.Sitemap {
  const origin = siteOrigin(configuredOrigin);
  return origin ? [{ url: origin + '/' }, { url: origin + '/about' }] : [];
}

export function publicRobots(configuredOrigin?: string): MetadataRoute.Robots {
  const origin = siteOrigin(configuredOrigin);
  // Private HTML remains crawlable so crawlers can see noindex. Authentication
  // still enforces access; robots directives are not a security boundary.
  return { rules: { userAgent: '*', allow: '/', disallow: '/api/' },
    ...(origin ? { sitemap: origin + '/sitemap.xml' } : {}) };
}

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
