import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DEMO_PASSWORD, signInUi } from './helpers';

/** Phone-sized viewport: no horizontal overflow on key pages, and the navigation drawer works. */
const ACCOUNTS = process.env.QA_ACCOUNTS;
test.skip(!ACCOUNTS, 'QA_ACCOUNTS is required');
const qa = ACCOUNTS ? (JSON.parse(readFileSync(ACCOUNTS, 'utf8')) as { password: string; pets: Record<string, string> }) : null;
const SHOTS = process.env.QA_TOUR_OUT ? join(process.env.QA_TOUR_OUT, 'mobile') : join(__dirname, '../test-results/qa-mobile');
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
test.describe.configure({ mode: 'serial', timeout: 10 * 60_000 });

async function noOverflow(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => undefined);
  const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
  await page.screenshot({ path: join(SHOTS, `${path.replace(/[^a-z0-9]+/gi, '_')}.jpeg`), type: 'jpeg', quality: 55 });
  expect(scroll, `${path} overflows horizontally (${scroll}px > ${width}px)`).toBeLessThanOrEqual(width + 1);
}

test('public pages fit a phone screen', async ({ page }) => {
  for (const p of ['/', '/clinics', '/blog', '/login', '/register']) await noOverflow(page, p);
});

test('owner pages fit a phone screen and the menu drawer navigates', async ({ page }) => {
  await page.goto('/login');
  await signInUi(page, 'qa.amelia@qa.petcare.test', qa!.password);
  for (const p of ['/dashboard', '/pets', `/pets/${qa!.pets.bella}`, `/activity?pet=${qa!.pets.bella}`, '/appointments', '/settings']) await noOverflow(page, p);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('dialog').getByRole('link', { name: /Vaccinations/ }).click();
  await expect(page).toHaveURL(/\/vaccinations/);
});

test('clinic and admin pages fit a phone screen', async ({ page }) => {
  await page.goto('/login');
  await signInUi(page, 'qa.grace@qa.petcare.test', qa!.password);
  for (const p of ['/clinic/dashboard', '/clinic/appointments', '/clinic/inventory']) await noOverflow(page, p);
  await page.context().clearCookies();
  await page.goto('/login');
  await signInUi(page, 'admin@demo.petcare.local', DEMO_PASSWORD);
  for (const p of ['/admin/dashboard', '/admin/users']) await noOverflow(page, p);
});
