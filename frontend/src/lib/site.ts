/** Public origin of the web app, for canonical URLs, Open Graph, robots.txt and the sitemap. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

/** Public, indexable marketing and content pages. */
export const PUBLIC_PAGES = ['/', '/features', '/how-it-works', '/for-clinics', '/pet-health', '/clinics', '/doctors', '/blog', '/library', '/help', '/about', '/contact', '/privacy', '/terms'];
