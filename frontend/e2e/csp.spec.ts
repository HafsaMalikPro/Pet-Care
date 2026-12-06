import { expect, test, type Page } from '@playwright/test';
import { DEMO_PASSWORD, signInUi } from './helpers';

/**
 * Nonce-based Content-Security-Policy in a real browser: the app hydrates and works with no violations, every
 * script carries the request's nonce, and script injected into the page does not run.
 */
async function watchViolations(page: Page) {
  const violations: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) violations.push(m.text()); });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __csp: string[] }).__csp ??= [];
      (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  return async () => [...violations, ...((await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])))];
}

test('public and signed-in pages hydrate under the nonce CSP with no violations', async ({ page }) => {
  const violations = await watchViolations(page);
  for (const path of ['/', '/clinics', '/register']) {
    const res = await page.goto(path);
    const csp = res!.headers()['content-security-policy'];
    expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    const nonce = /'nonce-([^']+)'/.exec(csp)![1];
    // every script element Next.js rendered carries this request's nonce
    const scripts = await page.$$eval('script', (els) => els.map((s) => (s as HTMLScriptElement).nonce));
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.every((n) => n === nonce)).toBe(true);
  }
  // hydrated: client-side validation runs (only possible if the scripts executed)
  await page.goto('/register');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('You must accept the terms to continue')).toBeVisible();

  await page.goto('/login');
  await signInUi(page, 'owner@demo.petcare.local', DEMO_PASSWORD);
  await page.waitForURL(/\/dashboard/);
  await page.goto('/pets');
  await expect(page.getByRole('heading').first()).toBeVisible();
  expect(await violations()).toEqual([]);
});

/**
 * XSS delivers markup, not trusted code: injected <script> tags, inline event handlers and javascript: URLs must not
 * run. Scripts created by already-trusted code (createElement('script'), createContextualFragment) are allowed by
 * 'strict-dynamic' by design; application code is kept free of those sinks by src/lib/dom-sinks.test.ts.
 */
test('markup injected into the page cannot execute script', async ({ page }) => {
  await page.goto('/clinics');
  const ran = await page.evaluate(async () => {
    const w = window as unknown as Record<string, boolean>;
    const host = document.createElement('div');
    document.body.appendChild(host);
    host.innerHTML = '<script>window.__a = true<\/script><img src="data:," onload="window.__b = true"><img src="x" onerror="window.__c = true"><svg onload="window.__d = true"></svg>';
    const a = document.createElement('a'); a.href = 'javascript:window.__e = true'; host.appendChild(a); a.click();
    await new Promise((r) => setTimeout(r, 500));
    return ['__a', '__b', '__c', '__d', '__e'].filter((k) => w[k]);
  });
  expect(ran).toEqual([]);
});
