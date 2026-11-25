import type { NextConfig } from 'next';
import { homedir } from 'os';

const API_INTERNAL_URL = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
// Directory that contains the resolved node_modules. Locally the pnpm store sits under the home
// directory (see pnpm-workspace.yaml); in containers/CI set MONOREPO_ROOT to the checkout root.
const ROOT = process.env.MONOREPO_ROOT ?? homedir();

// Content-Security-Policy. Next.js inlines its bootstrap scripts, so script-src needs 'unsafe-inline'
// (a nonce-based policy would force every page to render dynamically). Everything else is locked down.
const dev = process.env.NODE_ENV !== 'production';
const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
const SOCKET = process.env.NEXT_PUBLIC_SOCKET_URL || API_ORIGIN || 'http://localhost:4000';
// Origin of signed file URLs (API in local-storage mode, the S3 bucket in production). Unset: any https origin.
const STORAGE = process.env.NEXT_PUBLIC_STORAGE_ORIGIN ?? (dev ? 'http://localhost:4000' : 'https:');
const wsOf = (u: string) => u.replace(/^http/, 'ws');
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${STORAGE}`,
  "font-src 'self' data:",
  `connect-src 'self' ${API_ORIGIN} ${SOCKET} ${wsOf(SOCKET)} ${STORAGE}`.replace(/\s+/g, ' '),
  `media-src 'self' blob: ${STORAGE}`,
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // Production is HTTPS end to end. Skip the upgrade only for local production builds that talk to an http:// API.
  ...(dev || API_ORIGIN.startsWith('http://') ? [] : ['upgrade-insecure-requests']),
].join('; ');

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
          { key: 'Content-Security-Policy', value: CSP },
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
