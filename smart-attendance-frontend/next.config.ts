import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: __dirname,
  async rewrites() {
    const target = new URL(process.env.API_PROXY_TARGET || 'http://127.0.0.1:5000');
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password ||
        target.pathname !== '/' || target.search || target.hash) throw new Error('API_PROXY_TARGET must be a backend http(s) origin');
    return [{ source: '/api/:path*', destination: `${target.origin}/api/:path*` }];
  },
};

export default nextConfig;
