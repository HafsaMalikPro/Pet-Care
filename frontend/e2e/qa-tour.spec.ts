import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { API, BASE, DEMO_PASSWORD, signInUi } from './helpers';

/**
 * Real-browser tour of every page for every role, on realistic QA data (backend/scripts/qa-seed.ts).
 * Run: QA_ACCOUNTS=<qa-accounts.json> E2E_CHANNEL=chrome npx playwright test e2e/qa-tour.spec.ts
 * For each page it records: HTTP status, console errors, failed API calls, error states, broken images and
 * leaked values ("undefined", "NaN", "Invalid Date", "[object Object]"), and saves a screenshot.
 */
const ACCOUNTS = process.env.QA_ACCOUNTS;
test.skip(!ACCOUNTS, 'QA_ACCOUNTS (output of scripts/qa-seed.ts) is required');
const qa = ACCOUNTS ? (JSON.parse(readFileSync(ACCOUNTS, 'utf8')) as { password: string; clinics: Record<string, string>; pets: Record<string, string> }) : null;
const OUT = process.env.QA_TOUR_OUT ?? join(__dirname, '../test-results/qa-tour');
mkdirSync(join(OUT, 'shots'), { recursive: true });

interface PageResult { role: string; path: string; finalPath: string; status: number | null; ms: number; consoleErrors: string[]; failedApi: string[]; errorStates: string[]; badText: string[]; brokenImages: string[]; accessDenied: boolean }
const results: PageResult[] = [];
test.afterAll(() => writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2)));
test.describe.configure({ mode: 'serial', timeout: 30 * 60_000 });

async function visit(page: Page, role: string, path: string) {
  const consoleErrors: string[] = [];
  const failedApi: string[] = [];
  const onConsole = (m: import('@playwright/test').ConsoleMessage) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); };
  const onResponse = (r: import('@playwright/test').Response) => { if (r.url().includes('/api/v1/') && r.status() >= 400) failedApi.push(`${r.request().method()} ${new URL(r.url()).pathname} → ${r.status()}`); };
  page.on('console', onConsole);
  page.on('response', onResponse);
  const t0 = Date.now();
  const res = await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  // The realtime socket keeps the network busy, so networkidle is capped rather than awaited fully.
  await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => undefined);
  await page.waitForTimeout(400);
  const ms = Date.now() - t0;
  const text = await page.locator('main, body').first().innerText().catch(() => '');
  const badText = [...new Set((text.match(/\b(undefined|NaN|Invalid Date|\[object Object\])\b/g) ?? []))];
  const errorStates = await page.getByText(/We couldn’t load this|Something went wrong/).allInnerTexts().catch(() => []);
  const brokenImages = await page.$$eval('img', (imgs) => imgs.filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth === 0).map((i) => (i as HTMLImageElement).src));
  const accessDenied = /don.t have access|not have permission/i.test(text);
  const name = `${role}${path}`.replace(/[^a-z0-9]+/gi, '_').slice(0, 120);
  await page.screenshot({ path: join(OUT, 'shots', `${name}.jpeg`), type: 'jpeg', quality: 55, fullPage: true }).catch(() => undefined);
  page.off('console', onConsole);
  page.off('response', onResponse);
  results.push({ role, path, finalPath: new URL(page.url()).pathname + new URL(page.url()).search, status: res?.status() ?? null, ms, consoleErrors, failedApi, errorStates, badText, brokenImages, accessDenied });
  writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2)); // incremental: nothing is lost if a run stops
}

async function signIn(page: Page, email: string, password = qa!.password) {
  await page.context().clearCookies();
  await page.goto('/login');
  await signInUi(page, email, password);
}
async function json<T>(page: Page, path: string, clinic?: string): Promise<T> {
  const r = await page.request.get(`${API}/api/v1${path}`, { headers: clinic ? { 'X-Clinic-Id': clinic } : {} });
  expect(r.ok(), `${path} → ${r.status()}`).toBeTruthy();
  return (await r.json()).data as T;
}

test('anonymous visitor: every public page', async ({ page }) => {
  const blog = await json<{ slug: string }[]>(page, '/content?type=BLOG&pageSize=1');
  const lib = await json<{ slug: string }[]>(page, '/content?type=LIBRARY&pageSize=1');
  const help = await json<{ slug: string }[]>(page, '/content?type=HELP&pageSize=1');
  const clinics = await json<{ slug: string; id: string }[]>(page, '/clinics?pageSize=5');
  const doctors = await json<{ id: string }[]>(page, '/doctors?pageSize=1');
  for (const p of ['/', '/about', '/features', '/how-it-works', '/for-clinics', '/pet-health', '/contact', '/privacy', '/terms', '/blog', `/blog/${blog[0].slug}`, '/library', `/library/${lib[0].slug}`, '/help', `/help/${help[0].slug}`, '/clinics', `/clinics/${clinics[0].slug}`, '/doctors', `/doctors/${doctors[0].id}`, '/login', '/register', '/forgot-password', '/reset-password?token=invalid-token-value', '/verify-email?token=invalid-token-value', '/invitations/accept?token=invalid-token-value', '/transfers/accept?token=invalid-token-value', '/dashboard', '/clinic/dashboard', '/admin/dashboard']) await visit(page, 'anonymous', p);
});

test('pet owner with a full history (Amelia)', async ({ page }) => {
  await signIn(page, 'qa.amelia@qa.petcare.test');
  const bella = qa!.pets.bella;
  const appts = await json<{ id: string; status: string }[]>(page, '/appointments?pageSize=50');
  const done = appts.find((a) => a.status === 'COMPLETED');
  const upcoming = appts.find((a) => a.status === 'PENDING' || a.status === 'CONFIRMED');
  const invoices = await json<{ id: string }[]>(page, '/invoices');
  for (const p of ['/dashboard', '/onboarding', '/pets', '/pets/new', `/pets/${bella}`, `/pets/${bella}/edit`, `/medical-records?pet=${bella}`, `/vaccinations?pet=${bella}`, `/medications?pet=${qa!.pets.luna}`, `/laboratory?pet=${bella}`, '/appointments', '/appointments/new', ...(upcoming ? [`/appointments/${upcoming.id}`] : []), ...(done ? [`/appointments/${done.id}`, `/appointments/${done.id}/review`] : []), `/nutrition?pet=${bella}`, `/activity?pet=${bella}`, `/grooming?pet=${bella}`, '/caregivers', '/messages', '/notifications', '/assistant', '/reports', '/billing', ...(invoices[0] ? [`/billing/invoices/${invoices[0].id}`] : []), '/support', '/settings', '/settings?tab=notifications', '/settings?tab=security', '/settings?tab=plan', '/register-clinic']) await visit(page, 'owner-amelia', p);
});

test('pet owners with lab results, a large history, and no pets at all', async ({ page }) => {
  await signIn(page, 'qa.rahul@qa.petcare.test');
  for (const p of [`/laboratory?pet=${qa!.pets.milo}`, '/messages', `/pets/${qa!.pets.milo}`, '/billing']) await visit(page, 'owner-rahul', p);
  await signIn(page, 'qa.daniel@qa.petcare.test');
  for (const p of [`/activity?pet=${qa!.pets.thumper}`, `/pets/${qa!.pets.thumper}`, '/support']) await visit(page, 'owner-daniel', p);
  await signIn(page, 'qa.hannah@qa.petcare.test');
  for (const p of ['/dashboard', '/pets', '/appointments', '/vaccinations', '/medications', '/billing', '/messages', '/caregivers', '/reports']) await visit(page, 'owner-hannah-empty', p);
});

test('pet sitter (Liam): only the shared pets', async ({ page }) => {
  await signIn(page, 'qa.liam@qa.petcare.test');
  for (const p of ['/dashboard', '/pets', `/pets/${qa!.pets.bella}`, `/activity?pet=${qa!.pets.bella}`, `/pets/${qa!.pets.luna}`, `/pets/${qa!.pets.milo}`]) await visit(page, 'sitter-liam', p);
});

const CLINIC_PAGES = ['/clinic/dashboard', '/clinic/appointments', '/clinic/calendar', '/clinic/patients', '/clinic/consultations', '/clinic/consultations/new', '/clinic/prescriptions', '/clinic/pharmacy', '/clinic/inventory', '/clinic/laboratory', '/clinic/billing', '/clinic/messages', '/clinic/reviews', '/clinic/reports', '/clinic/staff', '/clinic/doctors', '/clinic/branches', '/clinic/settings', '/clinic/settings?tab=tier'];

test('clinic staff by role at Riverside', async ({ page }) => {
  for (const [role, email] of [['clinic-admin-grace', 'qa.grace@qa.petcare.test'], ['vet-priya', 'qa.priya@qa.petcare.test'], ['reception-tom', 'qa.tom@qa.petcare.test'], ['lab-ana', 'qa.ana@qa.petcare.test'], ['pharmacist-marcus', 'qa.marcus@qa.petcare.test']] as const) {
    await signIn(page, email);
    const extra: string[] = [];
    if (role === 'clinic-admin-grace') {
      const consults = await json<{ id: string }[]>(page, '/clinic/consultations?pageSize=5', qa!.clinics.riverside);
      extra.push(`/clinic/patients/${qa!.pets.bella}`, ...(consults[0] ? [`/clinic/consultations/${consults[0].id}`] : []));
    }
    for (const p of [...CLINIC_PAGES, ...extra]) await visit(page, role, p);
  }
});

test('platform administrator', async ({ page }) => {
  await signIn(page, 'admin@demo.petcare.local', DEMO_PASSWORD);
  for (const p of ['/admin', '/admin/dashboard', '/admin/users', '/admin/clinics', '/admin/verification', '/admin/doctors', '/admin/catalogs', '/admin/subscriptions', '/admin/reviews', '/admin/content', '/admin/support', '/admin/reports', '/admin/audit-logs', '/admin/settings', '/admin/system']) await visit(page, 'platform-admin', p);
});
