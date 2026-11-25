import type { NextConfig } from 'next';
import { homedir } from 'os';

const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
// Directory that contains the resolved node_modules. Locally the pnpm store sits under the home
// directory (see pnpm-workspace.yaml); in containers/CI set MONOREPO_ROOT to the checkout root.
const ROOT = process.env.MONOREPO_ROOT ?? homedir();

// The Content-Security-Policy is nonce-based and set per request by src/proxy.ts (see src/lib/csp.ts).
const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  // Build output is kept in a *.nosync folder so iCloud (Desktop sync) does not evict it.
  distDir: '.next.nosync',
  reactStrictMode: true,
  poweredByHeader: false,
  // pnpm's virtual store lives outside the project (see pnpm-workspace.yaml); allow resolving it.
  turbopack: { root: ROOT },
  outputFileTracingRoot: ROOT,
  async rewrites() {
    // Development convenience only: in production the browser calls NEXT_PUBLIC_API_URL directly.
    if (API_ORIGIN) return [];
    // Same-origin API: auth cookies stay first-party and no CORS is needed in the browser.
    return [{ source: '/api/v1/:path*', destination: `${API_INTERNAL_URL}/api/v1/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
        ],
      },
    ];
  },
};

export default nextConfig;
