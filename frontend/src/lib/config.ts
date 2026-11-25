/**
 * Where the browser reaches the API.
 * - Production: NEXT_PUBLIC_API_URL=https://api.<domain> (direct, credentialed CORS; Vercel never proxies API or WebSocket traffic).
 * - Development: unset, so the same-origin /api/v1 rewrite to the local API is used.
 */
const API_ORIGIN = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
export const API_BASE = `${API_ORIGIN}/api/v1`;

/** Socket.IO endpoint (defaults to the API origin, else the local API on :4000). */
export function socketUrl(): string | null {
  if (typeof window === 'undefined') return null;
  return process.env.NEXT_PUBLIC_SOCKET_URL || API_ORIGIN || `${window.location.protocol}//${window.location.hostname}:4000`;
}
