import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site';
import { PROTECTED } from '../proxy';

/** Crawl hygiene only: private areas also require sign-in and are enforced by the API. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/login', '/register', '/invitations/', '/transfers/', '/shared/', ...PROTECTED.flatMap((p) => [`${p}$`, `${p}/`])] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
