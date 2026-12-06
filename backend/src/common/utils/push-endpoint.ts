/**
 * Web Push endpoints are URLs the server later POSTs to. Accepting any URL would let a signed-in user make the API or
 * worker send requests to internal hosts (SSRF). Only https endpoints on known browser push services are accepted.
 * Override with PUSH_ENDPOINT_HOSTS (comma-separated; a leading "*." matches any subdomain).
 */
export const DEFAULT_PUSH_ENDPOINT_HOSTS = [
  'fcm.googleapis.com', // Chrome, Edge (Chromium), Opera, Samsung Internet
  'android.googleapis.com',
  'updates.push.services.mozilla.com', // Firefox
  '*.push.services.mozilla.com',
  '*.notify.windows.com', // legacy Edge
  'web.push.apple.com', // Safari 16+
  '*.push.apple.com',
];

function allowedHosts(): string[] {
  const raw = process.env.PUSH_ENDPOINT_HOSTS?.trim();
  return raw ? raw.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean) : DEFAULT_PUSH_ENDPOINT_HOSTS;
}

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false;
  const host = url.hostname.toLowerCase();
  return allowedHosts().some((h) => (h.startsWith('*.') ? host.endsWith(h.slice(1)) && host.length > h.length - 1 : host === h));
}
