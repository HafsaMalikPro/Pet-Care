import type { NextConfig } from 'next';
import { homedir } from 'os';
import { resolve } from 'path';

const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
// Vercel builds with the project Root Directory set to `frontend` (VERCEL=1 during the build).
const ON_VERCEL = Boolean(process.env.VERCEL);
// Directory that contains the resolved node_modules. Locally the pnpm store sits under the home
// directory (see pnpm-workspace.yaml); on Vercel it is the checkout root; in containers/CI set MONOREPO_ROOT.
const ROOT = process.env.MONOREPO_ROOT ?? (ON_VERCEL ? resolve(process.cwd(), '..') : homedir());

// The Content-Security-Policy is nonce-based and set per request by src/proxy.ts (see src/lib/csp.ts).
const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  // Locally the build output is kept in a *.nosync folder so iCloud (Desktop sync) does not evict it; Vercel uses the default.
  distDir: ON_VERCEL ? '.next' : '.next.nosync',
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
