import { type APIRequestContext, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { API, apiLogin, clinicApi, ok, signInUi, uniqueEmail, waitForEmail } from './helpers';

/**
 * Cross-user authorization through the real stack (Next.js → API → PostgreSQL/Redis → worker → email).
 * Each actor has an isolated browser context with real auth cookies; UI assertions are what the user sees,
 * API assertions (through the same origin and cookies) prove the backend enforces it, not just the UI.
 */
test.describe.configure({ mode: 'serial' });

const PASSWORD = 'E2e-Sup3r-Secret!';
interface Actor { ctx: BrowserContext; page: Page; api: APIRequestContext; email: string; id: string }

/** Cookie-authenticated API calls from the actor's browser context (adds the CSRF double-submit header). */
async function call(a: Actor, method: 'get' | 'post' | 'put' | 'delete', path: string, data?: unknown) {
  const csrf = (await a.ctx.cookies()).find((c) => c.name === 'pc_csrf')?.value ?? '';
  return a.api[method](`${API}/api/v1${path}`, { data, headers: { 'X-CSRF-Token': csrf } });
}

async function actor(browser: import('@playwright/test').Browser, firstName: string): Promise<Actor> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const api = ctx.request; // shares the context's cookie jar
  await api.get(`${API}/api/v1/auth/providers`); // obtain the CSRF cookie
  const email = uniqueEmail();
  for (let attempt = 0; attempt < 4; attempt++) {
    const csrf = (await ctx.cookies()).find((c) => c.name === 'pc_csrf')?.value ?? '';
    const r = await api.post(`${API}/api/v1/auth/register`, { data: { email, password: PASSWORD, firstName, lastName: 'E2E', acceptTerms: true }, headers: { 'X-CSRF-Token': csrf } });
    if (r.status() === 429) { await page.waitForTimeout((Number(r.headers()['retry-after'] ?? 30) + 1) * 1000); continue; } // honour the real rate limit
    expect(r.status(), await r.text()).toBe(202); // no session, no account disclosure: sign in afterwards
    const login = await apiLogin(api, `${API}/api/v1/auth/login`, { email, password: PASSWORD }, { 'X-CSRF-Token': csrf });
    expect(login.status(), await login.text()).toBe(200);
    const id = (await login.json()).data.user.id as string;
    return { ctx, page, api, email, id };
  }
  throw new Error('registration kept being rate limited');
}

const notVisible = async (page: Page, path: string, secret: string) => {
  await page.goto(path);
  await expect(page.getByText(/not found|doesn’t exist|don’t have access/i).first()).toBeVisible();
  await expect(page.getByText(secret)).toHaveCount(0);
};

test('household caregiver: scoped access through an emailed invitation, removed on revocation', async ({ browser }) => {
  const owner = await actor(browser, 'Olive');
  const sitter = await actor(browser, 'Sid');
  const shared = await ok<{ id: string }>(call(owner, 'post', '/pets', { name: 'Shared Biscuit', speciesCode: 'DOG' }));
  const privatePet = await ok<{ id: string }>(call(owner, 'post', '/pets', { name: 'Private Pepper', speciesCode: 'CAT' }));
  const [household] = await ok<{ id: string }[]>(call(owner, 'get', '/households'));

  await test.step('owner invites a pet sitter to one pet; the invitation is delivered by the worker', async () => {
    await ok(call(owner, 'post', `/households/${household.id}/invitations`, { email: sitter.email, role: 'PET_SITTER', petIds: [shared.id], accessExpiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() }));
  });
  const mail = await waitForEmail(sitter.email, /shared pet care/i);
  const link = /https?:\/\/\S+\/invitations\/accept\?token=[^\s)]+/.exec(mail.text)![0];

  await test.step('a different signed-in account cannot accept the invitation', async () => {
    const intruder = await actor(browser, 'Ivy');
    const token = decodeURIComponent(new URL(link).searchParams.get('token')!);
    expect((await call(intruder, 'post', '/invitations/accept', { token })).status()).toBe(403);
    await intruder.ctx.close();
  });

  await test.step('the sitter accepts in the UI and sees only the shared pet', async () => {
    await sitter.page.goto(new URL(link).pathname + new URL(link).search);
    await sitter.page.getByRole('button', { name: 'Accept invitation' }).click();
    await sitter.page.waitForURL(/\/caregivers/);
    await sitter.page.goto(`/pets/${shared.id}`);
    await expect(sitter.page.getByRole('heading', { name: 'Shared Biscuit' })).toBeVisible();
    await notVisible(sitter.page, `/pets/${privatePet.id}`, 'Private Pepper');
    expect((await call(sitter, 'get', `/pets/${privatePet.id}`)).status()).toBe(404);
    // the sitter preset has no medical-record permission and cannot manage access
    expect((await call(sitter, 'get', `/pets/${shared.id}/medical-passport`)).status()).toBe(403);
    expect((await call(sitter, 'put', `/pets/${shared.id}/access/${sitter.id}`, { permissions: ['VIEW_PET_PROFILE', 'VIEW_MEDICAL_RECORDS'] })).status()).toBe(403);
  });

  await test.step('owner removes the sitter; access ends immediately', async () => {
    await ok(call(owner, 'delete', `/households/${household.id}/members/${sitter.id}`));
    expect((await call(sitter, 'get', `/pets/${shared.id}`)).status()).toBe(404);
    await notVisible(sitter.page, `/pets/${shared.id}`, 'Shared Biscuit');
  });
  await owner.ctx.close();
  await sitter.ctx.close();
});

test('ownership transfer: the new owner gets the pet and its history; the previous owner loses access', async ({ browser }) => {
  const from = await actor(browser, 'Fran');
  const to = await actor(browser, 'Toby');
  const pet = await ok<{ id: string }>(call(from, 'post', '/pets', { name: 'Rescue Rufus', speciesCode: 'DOG', dateOfBirth: '2020-05-01' }));
  await ok(call(from, 'post', `/pets/${pet.id}/vaccinations`, { vaccineName: 'Rabies', administeredAt: '2026-01-05', nextDueAt: '2027-01-05' }));
  await ok(call(from, 'post', `/pets/${pet.id}/transfers`, { email: to.email, message: 'Loves long walks' }));
  const mail = await waitForEmail(to.email, /wants to transfer .* on PetCare/);
  const link = new URL(/https?:\/\/\S+\/transfers\/accept\?token=[^\s)]+/.exec(mail.text)![0]);

  await test.step('an unverified recipient is told to verify first; nothing changes hands', async () => {
    await to.page.goto(link.pathname + link.search);
    await to.page.getByRole('button', { name: 'Accept Rescue Rufus' }).click();
    await expect(to.page.getByText('Verify your email address before accepting a pet')).toBeVisible();
    expect((await call(to, 'get', `/pets/${pet.id}`)).status()).toBe(404);
    expect((await call(from, 'get', `/pets/${pet.id}`)).status()).toBe(200);
  });

  await test.step('the recipient verifies through the emailed link, then accepts in the UI', async () => {
    const verify = await waitForEmail(to.email, /verify/i);
    await to.page.goto(`/verify-email?token=${/token=([^\s&]+)/.exec(verify.text)![1]}`);
    await expect(to.page.getByText(/verified/i).first()).toBeVisible();
    await to.page.goto(link.pathname + link.search);
    await to.page.getByRole('button', { name: 'Accept Rescue Rufus' }).click();
    await to.page.waitForURL(new RegExp(`/pets/${pet.id}$`));
    await expect(to.page.getByRole('heading', { name: 'Rescue Rufus' })).toBeVisible();
  });

  await test.step('medical history moved with the pet', async () => {
    const vax = await ok<{ vaccineName: string }[]>(call(to, 'get', `/pets/${pet.id}/vaccinations`));
    expect(vax.map((v) => v.vaccineName)).toContain('Rabies');
  });

  await test.step('the previous owner can no longer see or change the pet', async () => {
    expect((await call(from, 'get', `/pets/${pet.id}`)).status()).toBe(404);
    expect((await call(from, 'post', `/pets/${pet.id}/vaccinations`, { vaccineName: 'Lepto', administeredAt: '2026-02-01' })).status()).toBe(404);
    await notVisible(from.page, `/pets/${pet.id}`, 'Rescue Rufus');
  });
  await from.ctx.close();
  await to.ctx.close();
});

test('clinic consent and tenant isolation', async ({ browser }) => {
  const owner = await actor(browser, 'Cleo');
  const pet = await ok<{ id: string }>(call(owner, 'post', '/pets', { name: 'Consent Coco', speciesCode: 'CAT' }));
  const { api: vet, clinicId } = await clinicApi('vet@demo.petcare.local');

  await test.step('a clinic with no relationship or consent cannot read the pet', async () => {
    expect((await vet.get(`/api/v1/clinic/patients/${pet.id}`)).status()).toBe(404);
    // clinic staff have no owner-side access either
    expect((await vet.get(`/api/v1/pets/${pet.id}`, { headers: { 'X-Clinic-Id': '' } })).status()).toBe(404);
  });

  await test.step('owner shares full history; the clinic can read it', async () => {
    await ok(call(owner, 'post', `/pets/${pet.id}/clinic-access`, { clinicId, scope: 'FULL' }));
    const p = await ok<{ name: string }>(vet.get(`/api/v1/clinic/patients/${pet.id}`));
    expect(JSON.stringify(p)).toContain('Consent Coco');
  });

  await test.step('owner revokes; access ends', async () => {
    await ok(call(owner, 'delete', `/pets/${pet.id}/clinic-access/${clinicId}`));
    expect((await vet.get(`/api/v1/clinic/patients/${pet.id}`)).status()).toBe(404);
  });

  await test.step('staff cannot act for a clinic they do not belong to', async () => {
    const forged = await vet.get('/api/v1/clinic/dashboard', { headers: { 'X-Clinic-Id': '00000000-0000-4000-8000-000000000000' } });
    expect([403, 404]).toContain(forged.status());
  });

  await test.step('an owner cannot use clinic or admin APIs, and the admin UI shows no platform data', async () => {
    expect((await owner.api.get(`${API}/api/v1/clinic/dashboard`, { headers: { 'X-Clinic-Id': clinicId } })).status()).toBe(403);
    expect((await call(owner, 'get', '/admin/users')).status()).toBe(403);
    await owner.page.goto('/admin/users');
    await expect(owner.page.getByText('admin@demo.petcare.local')).toHaveCount(0);
  });
  await owner.ctx.close();
});

test('signed-out visitors are sent to login, and the return path cannot redirect off-site', async ({ page }) => {
  await page.goto('/pets');
  await page.waitForURL(/\/login\?next=%2Fpets/);
  await page.goto('/login?next=//evil.example');
  await signInUi(page, 'owner@demo.petcare.local', process.env.DEMO_PASSWORD ?? 'DemoPassword123');
  expect(new URL(page.url()).host).toBe('localhost:3000');
});

test('realtime: a notification reaches the open page over the WebSocket (no reload, faster than polling)', async ({ browser }) => {
  const sender = await actor(browser, 'Rhea');
  const recipient = await actor(browser, 'Remy');
  const sockets: string[] = [];
  recipient.page.on('websocket', (ws) => sockets.push(ws.url()));
  await recipient.page.goto('/dashboard');
  const bell = recipient.page.locator('a[href="/notifications"][aria-label]'); // header bell (the sidebar link has no aria-label)
  await expect(bell).toHaveAttribute('aria-label', 'Notifications');
  await expect.poll(() => sockets.length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect(new URL(sockets[0]).origin.replace(/^ws/, 'http')).toBe(new URL(API).origin); // straight to the API host
  expect(sockets[0]).not.toContain('ticket='); // the ticket travels in the Socket.IO auth payload, not the URL

  const pet = await ok<{ id: string }>(call(sender, 'post', '/pets', { name: 'Realtime Rex', speciesCode: 'DOG' }));
  await ok(call(sender, 'post', `/pets/${pet.id}/transfers`, { email: recipient.email }));
  // the unread badge refetches every 60 s; seeing it within 15 s proves the socket push
  await expect(bell).toHaveAttribute('aria-label', '1 unread notifications', { timeout: 15_000 });
  await sender.ctx.close();
  await recipient.ctx.close();
});
