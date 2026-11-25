import { expect, request, test } from '@playwright/test';
import { API, apiLogin, clinicApi, DEMO_PASSWORD, isoDay, ok, signInUi } from './helpers';

/** Phase 8 features in a real browser against the real API: push service worker, clinic prescription management, health-profile edits, system health. */

test('the push service worker registers under the nonce CSP, and Settings explains device push', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) violations.push(m.text()); });
  await page.goto('/login');
  await signInUi(page, 'owner@demo.petcare.local', DEMO_PASSWORD);
  await page.waitForURL(/\/dashboard/);
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.register('/sw.js', { scope: '/' })).scope);
  expect(scope).toMatch(/\/$/);
  await page.goto('/settings?tab=notifications');
  await page.getByRole('tab', { name: 'Notifications' }).click();
  const card = page.getByTestId('device-push');
  await expect(card).toBeVisible();
  // The card must match the server's push configuration: without VAPID keys it says push is not enabled (no switch
  // that cannot work); with keys it offers the switch, unless this browser context has no Push API at all.
  const { enabled } = (await (await page.request.get(`${API}/api/v1/push/public-key`)).json()).data as { enabled: boolean };
  if (enabled) {
    await expect(card.getByRole('button', { name: 'Turn on for this device' }).or(card.getByText(/does not support push/))).toBeVisible();
    await expect(card.getByText(/not enabled on this PetCare deployment/)).toHaveCount(0);
  } else {
    await expect(card.getByText(/not enabled on this PetCare deployment|does not support push/)).toBeVisible();
    await expect(card.getByRole('button', { name: /Turn on/ })).toHaveCount(0);
  }
  expect(violations).toEqual([]);
});

test('a veterinarian views, changes and discontinues a prescription (history recorded)', async ({ page }) => {
  const vet = await clinicApi('vet@demo.petcare.local');
  const patients = await ok<{ id: string; name: string }[]>(vet.api.get('/api/v1/clinic/patients', { params: { pageSize: 5 } }));
  expect(patients.length).toBeGreaterThan(0);
  const med = `E2E Carprofen ${Date.now()}`;
  const rx = await ok<{ id: string }>(vet.api.post('/api/v1/prescriptions', { data: { petId: patients[0].id, items: [{ medicationName: med, dosage: '1 tablet', route: 'Oral', frequency: 'Daily', timesOfDay: ['08:00'], startDate: isoDay(0), durationDays: 5 }] } }));

  await page.goto('/login');
  await signInUi(page, 'vet@demo.petcare.local', DEMO_PASSWORD);
  await page.goto('/clinic/prescriptions');
  await page.getByLabel('Search').fill(med);
  const row = page.getByRole('row', { name: new RegExp(med) });
  await row.getByRole('button', { name: 'Manage' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('rx-detail')).toContainText(med);
  await dialog.getByRole('button', { name: 'Change schedule' }).click();
  await dialog.getByLabel('Reason for change').fill('Dose adjusted at recheck');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(/Prescription updated/)).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Discontinue' }).click();
  await page.getByLabel('Reason (shown to the owner)').fill('Course finished early');
  await page.getByRole('alertdialog').or(page.getByRole('dialog').last()).getByRole('button', { name: 'Discontinue' }).click();
  await expect(page.getByText('Prescription discontinued')).toBeVisible();

  const after = await ok<{ status: string; discontinueReason: string; changes: { changeType: string }[] }>(vet.api.get(`/api/v1/clinic/prescriptions/${rx.id}`));
  expect(after.status).toBe('DISCONTINUED');
  expect(after.discontinueReason).toBe('Course finished early');
  expect(after.changes.map((c) => c.changeType)).toEqual(expect.arrayContaining(['UPDATED']));
});

test('an owner edits an allergy in the health profile', async ({ page }) => {
  const anon = await request.newContext({ baseURL: API });
  const token = (await (await apiLogin(anon, '/api/v1/auth/login', { email: 'owner@demo.petcare.local', password: DEMO_PASSWORD })).json()).data.accessToken as string;
  const owner = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  const [pet] = await ok<{ id: string }[]>(owner.get('/api/v1/pets'));
  const allergen = `E2E pollen ${Date.now()}`;
  const a = await ok<{ id: string }>(owner.post(`/api/v1/pets/${pet.id}/allergies`, { data: { allergen } }));

  await page.goto('/login');
  await signInUi(page, 'owner@demo.petcare.local', DEMO_PASSWORD);
  await page.goto(`/pets/${pet.id}`);
  await page.getByRole('tab', { name: 'Health profile' }).click();
  const item = page.getByRole('listitem').filter({ hasText: allergen });
  await item.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Reaction').fill('Sneezing in spring');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Allergies: updated')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: allergen })).toContainText('Sneezing in spring');
  await ok(owner.delete(`/api/v1/pets/${pet.id}/allergies/${a.id}`));
});

test('platform admins see worker and queue health', async ({ page }) => {
  await page.goto('/login');
  await signInUi(page, 'admin@demo.petcare.local', DEMO_PASSWORD);
  await page.goto('/admin/system');
  await expect(page.getByTestId('workers')).toContainText(/running/);
  await expect(page.getByRole('cell', { name: 'email', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'medical-report-exports' })).toBeVisible();
});
