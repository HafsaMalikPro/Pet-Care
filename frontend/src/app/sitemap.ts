import type { MetadataRoute } from 'next';
import { serverGet } from '@/lib/server-api';
import { PUBLIC_PAGES, SITE_URL } from '@/lib/site';

export const revalidate = 3600;

/** Public pages plus verified clinic profiles. If the API is unreachable (e.g. at build time) only the static pages are listed. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = PUBLIC_PAGES.map((p) => ({ url: `${SITE_URL}${p === '/' ? '' : p}`, changeFrequency: 'weekly', priority: p === '/' ? 1 : 0.6 }));
  try {
    const res = await serverGet<{ slug: string }[]>('/clinics?pageSize=100', 3600);
    for (const c of res?.data ?? []) pages.push({ url: `${SITE_URL}/clinics/${encodeURIComponent(c.slug)}`, changeFrequency: 'weekly', priority: 0.5 });
  } catch {
    /* static pages only */
  }
  return pages;
}
