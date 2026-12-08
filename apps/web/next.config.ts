import type { NextConfig } from "next";

import { siteOrigin } from "./src/lib/public-discovery";

siteOrigin(process.env.SITE_ORIGIN);

const nextConfig: NextConfig = {
  outputFileTracingRoot: __dirname,
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        // These directives do not constrain Next inline hydration or scanner WASM.
        // A script-src policy needs a separate, verified nonce deployment.
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
      ],
    }, ...['auth', 'account', 'student', 'teacher', 'api'].map(prefix => ({
      source: `/${prefix}/:path*`,
      headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
    }))];
  },
  async rewrites() {
    const target = new URL(process.env.API_PROXY_TARGET || 'http://127.0.0.1:5000');
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password ||
        target.pathname !== '/' || target.search || target.hash) throw new Error('API_PROXY_TARGET must be a backend http(s) origin');
    return [{ source: '/api/:path*', destination: `${target.origin}/api/:path*` }];
  },
};

export default nextConfig;
