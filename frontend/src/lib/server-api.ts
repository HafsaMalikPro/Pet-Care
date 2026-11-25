import 'server-only';

const BASE = `${process.env.API_INTERNAL_URL ?? 'http://localhost:4000'}/api/v1`;

/** Server-side fetch for public, cacheable data (SEO pages). Returns null on 404; throws on other failures. */
export async function serverGet<T>(path: string, revalidate = 300): Promise<{ data: T; meta?: Record<string, unknown> } | null> {
  const res = await fetch(`${BASE}${path}`, { next: { revalidate }, headers: { Accept: 'application/json' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API ${res.status} for ${path}`);
  return res.json();
}
