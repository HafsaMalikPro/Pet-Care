import { chromium, expect, test } from '@playwright/test';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { readFileSync } from 'fs';
import { BASE, signInUi } from './helpers';

/**
 * LIVE Web Push through the browser vendor's push service (opt-in: PUSH_LIVE=1; needs VAPID keys on the API and
 * network access). Chrome subscribes with the server's VAPID key, PetCare's worker sends a real push via that
 * service, and the service worker must show it. Nothing is simulated.
 */
const ACCOUNTS = process.env.QA_ACCOUNTS;
test.skip(!ACCOUNTS || process.env.PUSH_LIVE !== '1', 'live push test is opt-in (PUSH_LIVE=1, QA_ACCOUNTS)');
const qa = ACCOUNTS ? (JSON.parse(readFileSync(ACCOUNTS, 'utf8')) as { password: string; clinics: Record<string, string>; pets: Record<string, string> }) : null;
test.describe.configure({ timeout: 5 * 60_000 });

test('a clinic confirmation reaches the owner as a browser push notification', async ({ browser }) => {
  // Chrome has no Push API in incognito-like contexts (crbug.com/41124656): use a real, temporary profile.
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'petcare-push-')), { channel: 'chrome', headless: false, permissions: ['notifications'], baseURL: BASE });
  const page = await ctx.newPage();
  await page.goto('/login');
  await signInUi(page, 'qa.amelia@qa.petcare.test', qa!.password);
  const csrf = async () => (await ctx.cookies()).find((c) => c.name === 'pc_csrf')?.value ?? '';

  // 1. Turn on push for this device through the UI.
  await page.goto('/settings?tab=notifications');
  await page.getByRole('tab', { name: 'Notifications' }).click();
  const card = page.getByTestId('device-push');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: /Turn on/ }).click();
  await expect(card.getByRole('button', { name: /Turn off/ })).toBeVisible({ timeout: 60_000 });
  const endpoint = await page.evaluate(async () => (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.endpoint ?? null);
  expect(endpoint, 'browser push subscription').toMatch(/^https:\/\//);

  // 2. Allow push for appointment updates.
  const prefs = (await (await page.request.get(`${BASE}/api/v1/notification-preferences`)).json()).data as { preferences: { category: string; inApp: boolean; email: boolean; push: boolean; sms: boolean }[] };
  const preferences = prefs.preferences.map((p) => (p.category === 'APPOINTMENT' ? { ...p, push: true } : p));
  expect((await page.request.put(`${BASE}/api/v1/notification-preferences`, { headers: { 'X-CSRF-Token': await csrf() }, data: { preferences } })).status()).toBe(200);

  // 3. Book a visit, then the clinic confirms it (the event that notifies the owner).
  const clinic = (await (await page.request.get(`${BASE}/api/v1/clinics/${qa!.clinics.riverside}`)).json()).data as { branches: { id: string }[]; services: { id: string }[] };
  const day = new Date(Date.now() + 12 * 86_400_000).toISOString().slice(0, 10);
  const av = (await (await page.request.get(`${BASE}/api/v1/clinics/${qa!.clinics.riverside}/availability?branchId=${clinic.branches[0].id}&serviceId=${clinic.services[0].id}&from=${day}&days=5`)).json()).data as { days: { slots: { startAt: string }[] }[] };
  const startAt = av.days.flatMap((d) => d.slots)[Math.floor(Math.random() * 10)].startAt;
  const booked = await page.request.post(`${BASE}/api/v1/appointments`, { headers: { 'X-CSRF-Token': await csrf(), 'Idempotency-Key': crypto.randomUUID() }, data: { petId: qa!.pets.bella, clinicId: qa!.clinics.riverside, branchId: clinic.branches[0].id, serviceId: clinic.services[0].id, startAt, reason: 'Push notification test' } });
  expect(booked.status(), await booked.text()).toBe(201);
  const apptId = (await booked.json()).data.id as string;
  const staff = await browser.newContext();
  const login = await staff.request.post(`${BASE}/api/v1/auth/login`, { data: { email: 'qa.tom@qa.petcare.test', password: qa!.password } });
  const token = (await login.json()).data.accessToken as string;
  const confirm = await staff.request.post(`${BASE}/api/v1/clinic/appointments/${apptId}/confirm`, { headers: { Authorization: `Bearer ${token}`, 'X-Clinic-Id': qa!.clinics.riverside } });
  expect(confirm.status(), await confirm.text()).toBe(200);

  // 4. The service worker must display a notification delivered by the push service.
  await expect.poll(async () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => `${n.title} | ${n.body}`)), { timeout: 120_000, intervals: [2_000] })
    .toEqual(expect.arrayContaining([expect.stringMatching(/confirm/i)]));
  console.log('PUSH NOTIFICATIONS', JSON.stringify(await page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, data: n.data })))));
  // 5. The service worker acknowledged it: the push delivery is DELIVERED (not merely accepted by the push service).
  await expect.poll(async () => {
    const list = (await (await page.request.get(`${BASE}/api/v1/notifications?pageSize=20`)).json()).data as { title: string; body: string; deliveries?: { channel: string; status: string }[] }[];
    return list.find((n) => /confirm/i.test(`${n.title} ${n.body}`))?.deliveries?.find((d) => d.channel === 'PUSH')?.status;
  }, { timeout: 60_000, intervals: [2_000] }).toBe('DELIVERED');
  await page.goto('/notifications');
  await expect(page.getByTestId('delivery-status').first()).toContainText('Push: delivered to your device');
  await staff.close();
  await ctx.close();
});
