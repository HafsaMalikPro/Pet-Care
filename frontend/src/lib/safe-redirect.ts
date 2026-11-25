/**
 * Only same-origin relative paths are allowed as post-login destinations (prevents open redirects via
 * `//evil.com`, `/\evil.com`, `/%2F%2Fevil.com` or `javascript:` values).
 */
export function safeNext(value: string | null | undefined, fallback: string | null = null): string | null {
  if (!value) return fallback;
  let v = value;
  try { v = decodeURIComponent(value); } catch { return fallback; }
  if (!v.startsWith('/') || v.startsWith('//') || v.startsWith('/\\') || /[\u0000-\u001f\\]/.test(v.slice(0, 3))) return fallback;
  try {
    const u = new URL(v, 'http://same.origin');
    if (u.origin !== 'http://same.origin') return fallback;
    return u.pathname + u.search + u.hash;
  } catch { return fallback; }
}
