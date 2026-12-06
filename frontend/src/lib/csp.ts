/**
 * Content-Security-Policy for every HTML response (set per request by `src/proxy.ts`).
 *
 * Scripts: a fresh nonce per request plus 'strict-dynamic'. Next.js reads the nonce from the request's CSP header
 * and stamps it on its bootstrap and chunk scripts, which may then load further chunks. No 'unsafe-inline' and no
 * host allowlist for scripts, so injected markup cannot run script (CSP3 browsers ignore 'self' under
 * 'strict-dynamic'; it is kept only as a fallback for very old browsers).
 * Styles keep 'unsafe-inline': React style attributes and next/font need it, and style injection cannot execute code.
 */
const dev = process.env.NODE_ENV !== 'production';
const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
const SOCKET = process.env.NEXT_PUBLIC_SOCKET_URL || API_ORIGIN || 'http://localhost:4000';
// Origin of signed file URLs (API in local-storage mode, the S3/R2 bucket in production). Unset: any https origin.
const STORAGE = process.env.NEXT_PUBLIC_STORAGE_ORIGIN ?? (dev ? 'http://localhost:4000' : 'https:');
const wsOf = (u: string) => u.replace(/^http/, 'ws');

export function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${STORAGE}`,
    "font-src 'self' data:",
    `connect-src 'self' ${API_ORIGIN} ${SOCKET} ${wsOf(SOCKET)} ${STORAGE}`.replace(/\s+/g, ' '),
    `media-src 'self' blob: ${STORAGE}`,
    // The push service worker (/sw.js). Without this, worker-src falls back to script-src, where 'strict-dynamic'
    // ignores 'self' and registration would be refused.
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Production is HTTPS end to end. Skip the upgrade only for local production builds that talk to an http:// API.
    ...(dev || API_ORIGIN.startsWith('http://') ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

/** 128 random bits, base64. Web Crypto works in the proxy (edge or Node runtime). */
export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
