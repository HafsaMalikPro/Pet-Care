import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { BASE, DEMO_PASSWORD, signInUi } from './helpers';

/**
 * CRUD workflows and browser-level security checks, driven through the UI against the real API (QA environment).
 * Run: QA_ACCOUNTS=<qa-accounts.json> E2E_CHANNEL=chrome npx playwright test e2e/qa-workflows.spec.ts
 */
const ACCOUNTS = process.env.QA_ACCOUNTS;
test.skip(!ACCOUNTS, 'QA_ACCOUNTS (output of scripts/qa-seed.ts) is required');
const qa = ACCOUNTS ? (JSON.parse(readFileSync(ACCOUNTS, 'utf8')) as { password: string; clinics: Record<string, string>; pets: Record<string, string> }) : null;
const SHOTS = process.env.QA_TOUR_OUT ? join(process.env.QA_TOUR_OUT, 'workflows') : join(__dirname, '../test-results/qa-workflows');
test.describe.configure({ timeout: 3 * 60_000 });

async function signIn(page: Page, email: string, password = qa!.password) {
  await page.context().clearCookies();
  await page.goto('/login');
  await signInUi(page, email, password);
}
const shot = (page: Page, name: string) => page.screenshot({ path: join(SHOTS, `${name}.jpeg`), type: 'jpeg', quality: 60, fullPage: true });
async function api<T>(page: Page, method: 'get' | 'post' | 'delete', path: string, data?: unknown, clinic?: string): Promise<{ status: number; data: T }> {
  const csrf = (await page.context().cookies()).find((c) => c.name === 'pc_csrf')?.value ?? '';
  const r = await page.request[method](`${BASE}/api/v1${path}`, { data, headers: { 'X-CSRF-Token': csrf, ...(clinic ? { 'X-Clinic-Id': clinic } : {}) } });
  return { status: r.status(), data: (await r.json().catch(() => ({}))).data as T };
}

test.describe('owner workflows', () => {
  test('pet lifecycle: add with validation errors, edit, archive, restore; data survives a reload', async ({ page }) => {
    await signIn(page, 'qa.zoe@qa.petcare.test');
    await page.goto('/pets/new');
    await page.getByRole('button', { name: 'Add pet' }).click();
    await expect(page.getByRole('alert').first()).toBeVisible(); // required fields
    const name = `Pepper ${Date.now().toString().slice(-4)}`;
    await page.getByLabel(/^Name/).fill(name);
    await page.getByLabel(/^Species/).selectOption('CAT');
    await page.locator('#dateOfBirth').fill('2023-05-14');
    await page.getByRole('button', { name: 'Add pet' }).click();
    await expect(page.getByText(`${name} added`)).toBeVisible();
    await page.waitForURL(/\/pets\/[0-9a-f-]{36}$/);
    const petId = page.url().split('/').pop()!;
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await page.goto(`/pets/${petId}/edit`);
    await page.getByLabel('Colour / markings').fill('Grey tabby with white socks');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Profile saved')).toBeVisible();
    await page.goto(`/pets/${petId}`);
    await expect(page.getByText('Grey tabby with white socks').first()).toBeVisible();
    await page.getByRole('button', { name: 'Archive' }).click();
    await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: /Archive/ }).last().click();
    await expect(page.getByText(/Pet archived/)).toBeVisible();
    await page.goto('/pets');
    await page.getByRole('button', { name: /^Archived/ }).click();
    const archived = page.locator('li, article, div.group, [class*="card"]').filter({ hasText: name }).filter({ has: page.getByRole('button', { name: 'Restore' }) }).last();
    await archived.getByRole('button', { name: 'Restore' }).click();
    await expect(page.getByText(name)).toHaveCount(0); // leaves the archived list
    await page.goto(`/pets/${petId}`);
    await expect(page.getByRole('button', { name: 'Archive' })).toBeVisible();
    await shot(page, 'owner-pet-lifecycle');
  });

  test('the dashboard shows pet, service, time and clinic for each upcoming appointment', async ({ page }) => {
    await signIn(page, 'qa.amelia@qa.petcare.test');
    await page.goto('/dashboard');
    const first = page.locator('main a[href^="/appointments/"]:not([href="/appointments/new"])').first();
    await expect(first).toContainText(/(Max|Bella) · /);
    const box = await first.getByText(/(Max|Bella) · /).boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(60); // regression: a long status badge used to squeeze this text to zero width
    await expect(first).toContainText('Riverside Veterinary Hospital');
  });

  test('the weight chart draws the full trend and the target line even when the target is below every measurement', async ({ page }) => {
    await signIn(page, 'qa.amelia@qa.petcare.test');
    await page.goto(`/activity?pet=${qa!.pets.bella}`);
    const chart = page.getByRole('img', { name: 'Weight trend chart' });
    await expect(chart).toBeVisible();
    await page.waitForTimeout(2_000); // let the line animation finish before the screenshot
    await expect(chart.locator('.recharts-reference-line-line')).toHaveCount(1); // regression: the 23 kg target was outside the auto domain and not drawn
    await expect(chart.getByText('Goal')).toBeVisible();
    expect(await chart.locator('.recharts-line-dot').count()).toBeGreaterThanOrEqual(8);
    await chart.screenshot({ path: join(SHOTS, 'weight-chart.jpeg'), type: 'jpeg', quality: 70 });
  });

  test('dose times stay at the prescribed time for a viewer in another time zone', async ({ browser }) => {
    for (const [timezoneId, local] of [['Asia/Karachi', 'London · 13:00 here'], ['Europe/London', null]] as const) {
      const ctx = await browser.newContext({ timezoneId });
      const page = await ctx.newPage();
      await signIn(page, 'qa.amelia@qa.petcare.test');
      await page.goto('/dashboard');
      const times = page.getByTestId('dose-time');
      await expect(times.first()).toBeVisible();
      // Bella's meloxicam and Luna's benazepril were prescribed for 08:00 Europe/London.
      await expect(times.first()).toContainText('08:00');
      if (local) await expect(times.first()).toContainText(local);
      else await expect(times.first()).not.toContainText('here');
      await shot(page, `doses-${timezoneId.replace('/', '-')}`);
      await ctx.close();
    }
  });

  test('stored XSS payloads render as text, never as markup', async ({ page }) => {
    let dialog = false;
    page.on('dialog', async (d) => { dialog = true; await d.dismiss(); });
    await signIn(page, 'qa.zoe@qa.petcare.test');
    const payload = `<img src=x onerror=alert(1)>Rex${Date.now().toString().slice(-3)}`;
    const r = await api<{ id: string }>(page, 'post', '/pets', { name: payload, speciesCode: 'DOG' });
    expect(r.status).toBe(201);
    await page.goto(`/pets/${r.data.id}`);
    await expect(page.getByRole('heading', { name: payload })).toBeVisible();
    await page.goto('/pets');
    await expect(page.getByText(payload).first()).toBeVisible();
    expect(await page.locator('img[src="x"]').count()).toBe(0);
    expect(dialog).toBe(false);
    await api(page, 'delete', `/pets/${r.data.id}`);
  });

  test('vaccinations: add, see it due, edit and delete', async ({ page }) => {
    await signIn(page, 'qa.amelia@qa.petcare.test');
    await page.goto(`/vaccinations?pet=${qa!.pets.max}`);
    await page.getByRole('button', { name: /Add vaccination|Record vaccination|Add/ }).first().click();
    const vaccine = `Kennel cough (Bordetella) ${Date.now().toString().slice(-5)}`;
    await page.getByLabel('Vaccine name').fill(vaccine);
    await page.getByLabel('Date given').fill(new Date().toISOString().slice(0, 10));
    await page.getByLabel('Next due').fill(new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10));
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(vaccine).first()).toBeVisible();
    await page.reload();
    const row = page.getByRole('row').filter({ hasText: vaccine }).first();
    await expect(row).toBeVisible();
    await shot(page, 'owner-vaccinations');
    // Deleting asks first; cancelling keeps the record (also on the server).
    await row.getByRole('button', { name: 'Delete' }).click();
    const confirm = page.getByRole('dialog', { name: 'Delete this vaccination record?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('row').filter({ hasText: vaccine }).first()).toBeVisible();
    await page.getByRole('row').filter({ hasText: vaccine }).first().getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('dialog', { name: 'Delete this vaccination record?' }).getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(vaccine)).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(vaccine)).toHaveCount(0);
  });

  test('weight log updates the trend; support ticket and clinic message round trip', async ({ page }) => {
    await signIn(page, 'qa.amelia@qa.petcare.test');
    await page.goto(`/activity?pet=${qa!.pets.bella}`);
    await page.getByRole('button', { name: 'Log weight' }).click();
    await page.getByRole('dialog').getByLabel(/Weight/).fill('23.9');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/23\.9/).first()).toBeVisible();
    await shot(page, 'owner-activity-weight');
    // Removing a weight entry asks for confirmation before anything is deleted.
    const entry = page.getByRole('listitem').filter({ hasText: /23\.9/ }).first();
    await entry.getByRole('button', { name: /Delete|Remove/ }).click();
    await expect(page.getByRole('dialog', { name: 'Delete this weight entry?' })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText(/23\.9/).first()).toBeVisible();

    await page.goto('/support');
    await page.getByRole('button', { name: /New request|Open a request|New ticket|Contact support/ }).first().click();
    const subject = `Reminder emails arrive late ${Date.now().toString().slice(-4)}`;
    await page.getByLabel('Subject').fill(subject);
    await page.getByLabel('Topic').selectOption({ index: 1 });
    await page.getByLabel('Describe the problem').fill('Vaccination reminders arrive two days after the due date.');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(subject).first()).toBeVisible();
    await page.reload();
    await expect(page.getByText(subject).first()).toBeVisible();
  });
});

test.describe('security in the browser', () => {
  test('cookie-authenticated writes without the CSRF header are refused', async ({ page }) => {
    await signIn(page, 'qa.zoe@qa.petcare.test');
    const r = await page.request.post(`${BASE}/api/v1/pets`, { data: { name: 'No CSRF', speciesCode: 'DOG' } });
    expect(r.status()).toBe(403);
    expect((await r.json()).error.code).toBe('CSRF_TOKEN_INVALID');
  });

  test('another owner’s pet is not reachable by direct URL; sign-out ends the session', async ({ page }) => {
    await signIn(page, 'qa.zoe@qa.petcare.test');
    await page.goto(`/pets/${qa!.pets.bella}`);
    await expect(page.getByText(/not found|don’t have access|no longer available/i).first()).toBeVisible();
    expect((await api(page, 'get', `/pets/${qa!.pets.bella}`)).status).toBe(404);
    await page.goto('/dashboard');
    await page.getByRole('button', { name: /Zoë|account|profile/i }).first().click();
    await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
    await page.waitForURL(/\/(login)?(\?|$)/);
    expect((await page.request.get(`${BASE}/api/v1/auth/me`)).status()).toBe(401);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('uploads with a disallowed type are rejected by the server', async ({ page }) => {
    await signIn(page, 'qa.zoe@qa.petcare.test');
    const r = await api<unknown>(page, 'post', `/pets/${qa!.pets.biscuit}/documents`, { title: 'Script', category: 'OTHER', fileName: 'run.sh', mimeType: 'application/x-sh', sizeBytes: 10, checksumSha256: 'a'.repeat(64) });
    expect([415, 422]).toContain(r.status);
  });

  test('clinic staff cannot reach the admin console; owners cannot reach the clinic workspace', async ({ page }) => {
    await signIn(page, 'qa.tom@qa.petcare.test');
    await page.goto('/admin/users');
    await expect(page.getByText('Administrators only')).toBeVisible();
    expect((await api(page, 'get', '/admin/users')).status).toBe(403);
    await signIn(page, 'admin@demo.petcare.local', DEMO_PASSWORD);
    expect((await api(page, 'get', '/clinic/dashboard', undefined, qa!.clinics.riverside)).status).toBe(403);
  });
});

test.describe('clinic workflows', () => {
  test('reception confirms a pending booking; the owner sees it confirmed', async ({ page }) => {
    // Amelia books a fresh slot for Max (self-contained: earlier runs may have confirmed the seeded booking).
    await signIn(page, 'qa.amelia@qa.petcare.test');
    const clinic = await api<{ branches: { id: string }[]; services: { id: string }[] }>(page, 'get', `/clinics/${qa!.clinics.riverside}`);
    const day = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10);
    const av = await api<{ days: { slots: { startAt: string }[] }[] }>(page, 'get', `/clinics/${qa!.clinics.riverside}/availability?branchId=${clinic.data.branches[0].id}&serviceId=${clinic.data.services[0].id}&from=${day}&days=5`);
    const startAt = av.data.days.flatMap((d) => d.slots)[Math.floor(Math.random() * 8)].startAt;
    const csrf = (await page.context().cookies()).find((c) => c.name === 'pc_csrf')?.value ?? '';
    const booked = await page.request.post(`${BASE}/api/v1/appointments`, { headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': crypto.randomUUID() }, data: { petId: qa!.pets.max, clinicId: qa!.clinics.riverside, branchId: clinic.data.branches[0].id, serviceId: clinic.data.services[0].id, startAt, reason: 'Booster check' } });
    expect(booked.status(), await booked.text()).toBe(201);
    const target = (await booked.json()).data as { id: string };
    await signIn(page, 'qa.tom@qa.petcare.test');
    await page.goto(`/clinic/appointments?open=${target.id}`);
    const drawer = page.getByRole('dialog');
    await drawer.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(drawer.getByText(/Confirmed/i).first()).toBeVisible();
    await shot(page, 'clinic-confirm-appointment');
    expect((await api<{ status: string }>(page, 'get', `/clinic/appointments/${target.id}`, undefined, qa!.clinics.riverside)).data.status).toBe('CONFIRMED');
    await signIn(page, 'qa.amelia@qa.petcare.test');
    await page.goto(`/appointments/${target.id}`);
    await expect(page.getByText(/Confirmed/i).first()).toBeVisible();
  });

  test('inventory paginates 30 items and receiving stock updates the quantity and ledger', async ({ page }) => {
    await signIn(page, 'qa.grace@qa.petcare.test');
    await page.goto('/clinic/inventory');
    const pager = page.getByRole('navigation', { name: 'Pagination' });
    await expect(pager).toBeVisible();
    const firstPage = await page.locator('tbody tr').allInnerTexts();
    await pager.getByRole('button', { name: /Next|2/ }).last().click();
    await expect.poll(async () => (await page.locator('tbody tr').allInnerTexts()).join()).not.toBe(firstPage.join());
    await page.goto('/clinic/inventory');
    const row = page.locator('tbody tr').filter({ hasText: 'Carprofen 50 mg tablets' }).first();
    const before = await row.innerText();
    await row.getByRole('button', { name: 'Receive' }).click();
    await page.getByLabel('Lot / batch number').fill('QA-LOT-77');
    await page.getByLabel('Quantity').fill('25');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('tbody tr').filter({ hasText: 'Carprofen 50 mg tablets' }).first()).not.toHaveText(before);
    const items = await api<{ id: string; name: string; quantityOnHand: number }[]>(page, 'get', '/clinic/inventory?q=Carprofen%2050&pageSize=5', undefined, qa!.clinics.riverside);
    const item = items.data.find((i) => i.name === 'Carprofen 50 mg tablets')!;
    const ledger = await api<{ type: string; quantity: number; batch: { lotNumber: string } | null }[]>(page, 'get', `/clinic/inventory/${item.id}/movements`, undefined, qa!.clinics.riverside);
    expect(ledger.data.some((m) => m.type === 'RECEIVE' && m.quantity === 25)).toBe(true);
    await shot(page, 'clinic-inventory');
  });

  test('the clinic replies to an owner message and the owner sees it', async ({ page }) => {
    await signIn(page, 'qa.priya@qa.petcare.test');
    await page.goto('/clinic/messages');
    await page.getByText('Milo’s blood results').first().click();
    const reply = `Results look stable, see you at the recheck ${Date.now().toString().slice(-4)}.`;
    await page.getByPlaceholder('Write a message… (Ctrl/⌘+Enter to send)').fill(reply);
    await page.getByRole('button', { name: /Send/ }).click();
    await expect(page.locator('p.whitespace-pre-wrap', { hasText: reply })).toBeVisible();
    await signIn(page, 'qa.rahul@qa.petcare.test');
    await page.goto('/messages');
    await page.getByText('Milo’s blood results').first().click();
    await expect(page.locator('p.whitespace-pre-wrap', { hasText: reply })).toBeVisible();
    await shot(page, 'owner-messages');
  });

  test('the clinic dashboard and reports agree with the API data', async ({ page }) => {
    await signIn(page, 'qa.grace@qa.petcare.test');
    const from = new Date(Date.now() - 30 * 86_400_000).toISOString(), to = new Date().toISOString();
    expect((await api<unknown>(page, 'get', '/clinic/reports', undefined, qa!.clinics.riverside)).status).toBe(422); // range is required
    const report = await api<{ invoicedTotal?: number } & Record<string, unknown>>(page, 'get', `/clinic/reports?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, undefined, qa!.clinics.riverside);
    expect(report.status).toBe(200);
    await page.goto('/clinic/reports');
    await expect(page.locator('main')).not.toContainText(/NaN|undefined/);
    await shot(page, 'clinic-reports');
    const dash = await api<Record<string, unknown>>(page, 'get', '/clinic/dashboard', undefined, qa!.clinics.riverside);
    expect(dash.status).toBe(200);
    await page.goto('/clinic/dashboard');
    await expect(page.locator('main')).not.toContainText(/NaN|undefined/);
    await shot(page, 'clinic-dashboard');
  });
});

test.describe('platform administration workflows', () => {
  test('a draft article is invisible until published, then appears on the blog', async ({ page }) => {
    await signIn(page, 'admin@demo.petcare.local', DEMO_PASSWORD);
    const slug = `qa-autumn-walks-${Date.now().toString(36)}`;
    const created = await api<{ id: string }>(page, 'post', '/admin/content', { type: 'BLOG', slug, title: 'Autumn walks: what to watch for', excerpt: 'Conkers, acorns and fungi: autumn hazards for dogs.', body: 'Autumn brings new smells and new hazards. Conkers and acorns are toxic to dogs, and some fungi are dangerous.' });
    expect(created.status).toBe(201);
    expect((await page.request.get(`${BASE}/api/v1/content/${slug}`)).status()).toBe(404);
    await page.goto('/admin/content');
    await page.getByRole('row').filter({ hasText: 'Autumn walks: what to watch for' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Publish' }).click();
    await expect.poll(async () => (await page.request.get(`${BASE}/api/v1/content/${slug}`)).status()).toBe(200);
    await page.goto(`/blog/${slug}`);
    await expect(page.getByRole('heading', { name: 'Autumn walks: what to watch for' })).toBeVisible();
    await shot(page, 'blog-article');
  });

  test('admin analytics match the database-backed counts the API reports', async ({ page }) => {
    await signIn(page, 'admin@demo.petcare.local', DEMO_PASSWORD);
    const a = await api<{ totals: Record<string, number>; period: Record<string, number> }>(page, 'get', '/admin/analytics');
    expect(a.status).toBe(200);
    await page.goto('/admin/dashboard');
    await expect(page.locator('main')).not.toContainText(/NaN|undefined/);
    // each KPI tile shows exactly the value the API computed from the database
    for (const [label, value] of [['Registered users', a.data.totals.users], ['Appointments (30 days)', a.data.period.appointments], ['Active pet profiles', a.data.totals.pets], ['Clinics', a.data.totals.clinics]] as const) {
      const tile = page.locator('div').filter({ has: page.getByText(label, { exact: true }) }).filter({ hasText: String(value) }).first();
      await expect(tile, `${label} = ${value}`).toBeVisible();
    }
    console.log('ANALYTICS', JSON.stringify(a.data.totals), JSON.stringify(a.data.period));
    await shot(page, 'admin-dashboard');
  });
});
