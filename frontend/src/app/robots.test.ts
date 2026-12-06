import { describe, expect, it } from 'vitest';
import robots from './robots';

/** Google-style matching: prefix match, `$` anchors the end. */
const blocked = (path: string) => {
  const rules = robots().rules as { disallow: string[] };
  return rules.disallow.some((r) => (r.endsWith('$') ? path === r.slice(0, -1) : path.startsWith(r)));
};

describe('robots.txt', () => {
  it('keeps private areas out of crawlers', () => {
    for (const p of ['/dashboard', '/pets/123', '/clinic', '/clinic/calendar', '/admin/users', '/api/v1/me', '/settings', '/shared/abc']) expect(blocked(p), p).toBe(true);
  });
  it('leaves the public directory and content indexable', () => {
    for (const p of ['/', '/clinics', '/clinics/harbor-view', '/doctors/abc', '/blog/post', '/library', '/pet-health']) expect(blocked(p), p).toBe(false);
  });
  it('points at the sitemap', () => {
    expect(robots().sitemap).toMatch(/\/sitemap\.xml$/);
  });
});
