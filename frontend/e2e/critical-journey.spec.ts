import { expect, test } from '@playwright/test';
import { randomUUID } from 'crypto';
import { clinicApi, isoDay, ok, registerInUi, uniqueEmail, waitForEmail } from './helpers';

/**
 * The critical journey from PROJECT_DOCUMENTATION §18.3, as one continuous scenario.
 * Owner steps run through the UI; clinic steps use the clinic's API as the seeded demo veterinarian.
 */
test.describe.configure({ mode: 'serial' });

test('owner and clinic complete the full care journey', async ({ page }) => {
  test.setTimeout(300_000); // may wait out the registration rate limit
  // Diagnostics: record the body of any unexpected API 401 (the client refreshes and retries, but we want to know why).
  page.on('response', (r) => { if (r.status() === 401 && r.url().includes('/api/v1/') && !/\/auth\/(me|refresh|login)/.test(r.url())) void r.text().then((t) => console.log(`[401] ${r.request().method()} ${r.url()} ${t}`)).catch(() => undefined); });
  const email = uniqueEmail();
  const password = 'E2e-Sup3r-Secret!';
  const petName = `Juniper ${Date.now() % 10000}`;

  await test.step('1. Register an owner (and verify email)', async () => {
    await registerInUi(page, { firstName: 'Erin', lastName: 'Tester', email, password });
    const mail = await waitForEmail(email, /verify/i);
    const token = /token=([^\s&]+)/.exec(mail.text)![1];
    await page.goto(`/verify-email?token=${token}`);
    await expect(page.getByText(/verified/i).first()).toBeVisible();
  });

  await test.step('2. Create a pet', async () => {
    await page.goto('/pets/new');
    await page.getByLabel('Name').fill(petName);
    await page.getByLabel('Species').selectOption('DOG');
    await page.getByRole('textbox', { name: 'Date of birth' }).fill('2021-03-14');
    await page.getByRole('button', { name: 'Add pet' }).click();
    await page.waitForURL(/\/pets\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name: petName })).toBeVisible();
  });
  const petId = page.url().split('/').pop()!;

  let clinicSlug = '';
  await test.step('3. Discover a clinic', async () => {
    await page.goto('/clinics');
    await page.getByPlaceholder('Clinic name, city or treatment').fill('Harbor View');
    await page.keyboard.press('Enter');
    const card = page.getByRole('link', { name: /Harbor View Veterinary Clinic/ }).first();
    await expect(card).toBeVisible();
    await card.click();
    await page.waitForURL(/\/clinics\/[a-z0-9-]+$/);
    clinicSlug = page.url().split('/').pop()!;
    await expect(page.getByRole('link', { name: /Book appointment/ })).toBeVisible();
  });

  let appointmentId = '';
  await test.step('4–5. View doctor availability and book an appointment', async () => {
    await page.getByRole('link', { name: /Book appointment/ }).click();
    await page.getByRole('button', { name: new RegExp(petName) }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: /Consultation/i }).first().click();
    await page.getByRole('button', { name: 'Choose a time' }).click();
    const tablist = page.getByRole('tablist', { name: 'Choose a day' });
    let found = false;
    for (let week = 0; week < 3 && !found; week++) {
      await expect(tablist.getByRole('tab').first()).toBeVisible();
      const enabled = tablist.locator('[role="tab"]:not([disabled])');
      if (await enabled.count()) { await enabled.first().click(); found = true; break; }
      await page.getByRole('button', { name: 'Next week' }).click();
    }
    expect(found, 'an available day within 3 weeks').toBeTruthy();
    await page.locator('button[aria-pressed]').first().click();
    await page.getByRole('button', { name: 'Reserve this time' }).click();
    await page.getByLabel('Reason for the visit').fill('Annual check-up and limping on front left paw');
    await page.getByRole('button', { name: 'Review booking' }).click();
    await page.getByRole('button', { name: 'Confirm booking' }).click();
    await page.waitForURL(/\/appointments\/[0-9a-f-]{36}/);
    appointmentId = /appointments\/([0-9a-f-]{36})/.exec(page.url())![1];
    await expect(page.getByText('Awaiting clinic confirmation').first()).toBeVisible();
  });

  const { api } = await clinicApi('vet@demo.petcare.local');

  await test.step('6. Clinic confirms the appointment', async () => {
    await ok(api.post(`/api/v1/clinic/appointments/${appointmentId}/confirm`));
    await page.reload();
    await expect(page.getByText('Confirmed', { exact: true }).first()).toBeVisible();
  });

  let consultationId = '';
  const followUp = isoDay(14);
  await test.step('7–8. Doctor completes the consultation and prescribes', async () => {
    const c = await ok<{ id: string; version: number }>(api.post('/api/v1/clinic/consultations', { data: { appointmentId } }));
    consultationId = c.id;
    await ok(api.post(`/api/v1/clinic/consultations/${c.id}/observations`, { data: { temperatureC: 38.5, heartRateBpm: 92, weightKg: 18.2 } }));
    await ok(api.post(`/api/v1/clinic/consultations/${c.id}/diagnoses`, { data: { name: 'Soft tissue strain' } }));
    await ok(api.patch(`/api/v1/clinic/consultations/${c.id}`, { data: { version: c.version, subjective: 'Limping for 3 days', assessment: 'Mild strain, front left', plan: 'Rest and anti-inflammatory', followUpDate: followUp, followUpInstructions: 'Recheck gait' } }));
    const soon = new Date(Date.now() + 20 * 60_000);
    const hhmm = soon.getUTCDate() === new Date().getUTCDate() ? soon.toISOString().slice(11, 16) : '23:59';
    await ok(api.post('/api/v1/prescriptions', { data: { petId, consultationId: c.id, items: [{ medicationName: 'Meloxicam', strength: '1.5 mg/ml', dosage: '0.6 ml', route: 'Oral', frequency: 'Once daily', timesOfDay: [hhmm], startDate: isoDay(0), durationDays: 5 }] } }));
    await ok(api.post(`/api/v1/clinic/consultations/${c.id}/sign`));
    const done = await api.post(`/api/v1/clinic/appointments/${appointmentId}/complete`);
    expect([200, 409]).toContain(done.status());
  });

  await test.step('9. Owner receives the prescription', async () => {
    await page.goto(`/medications?pet=${petId}`);
    await expect(page.getByText('Meloxicam').first()).toBeVisible();
  });

  await test.step('10. Owner records medication', async () => {
    const given = page.getByRole('button', { name: /Mark Meloxicam at .* as given/ }).first();
    await expect(given).toBeVisible();
    await given.click();
    await expect(page.getByText(/given/i).first()).toBeVisible();
  });

  let invoiceNumber = '';
  await test.step('11. Clinic generates an invoice', async () => {
    const inv = await ok<{ id: string; number: string }>(api.post('/api/v1/clinic/invoices', { data: { petId, appointmentId, items: [{ type: 'CONSULTATION', description: 'Consultation', quantity: 1, unitPrice: 45 }, { type: 'MEDICATION', description: 'Meloxicam 1.5 mg/ml', quantity: 1, unitPrice: 12 }] } }));
    const issued = await ok<{ number: string; total: number }>(api.post(`/api/v1/clinic/invoices/${inv.id}/issue`));
    invoiceNumber = issued.number;
    // Payments are out of scope: the former payment endpoint must not exist.
    expect((await api.post(`/api/v1/clinic/invoices/${inv.id}/payments`, { data: { amount: 1, method: 'CASH' }, headers: { 'Idempotency-Key': randomUUID() } })).status()).toBe(404);
  });

  await test.step('12. Owner views the invoice (settled directly with the clinic)', async () => {
    await page.goto('/billing');
    await page.getByRole('link', { name: invoiceNumber }).click();
    await expect(page.getByRole('heading', { name: `Invoice ${invoiceNumber}` })).toBeVisible();
    await expect(page.getByText('Issued', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/settle this invoice directly/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /pay/i })).toHaveCount(0);
    const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF' }).click()]);
    expect(pdf.suggestedFilename()).toBe(`${invoiceNumber}.pdf`);
  });

  await test.step('13. Follow-up reminder is scheduled', async () => {
    await page.goto('/dashboard');
    await expect(page.getByRole('list', { name: 'Scheduled reminders' }).getByText(`${petName}: Follow-up visit`).first()).toBeVisible();
  });

  await test.step('14. Owner exports the medical passport', async () => {
    await page.goto('/reports');
    const row = page.getByRole('listitem').filter({ hasText: petName }).first();
    await row.getByRole('button', { name: 'PDF' }).click();
    const download = page.getByRole('button', { name: 'Download' }).first();
    await expect(download).toBeVisible({ timeout: 60_000 });
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
    expect(file.suggestedFilename()).toMatch(/medical-passport\.pdf$/);
  });

  await test.step('Clinic record is signed and visible to the clinic', async () => {
    const c = await ok<{ status: string }>(api.get(`/api/v1/clinic/consultations/${consultationId}`));
    expect(c.status).toBe('SIGNED');
    expect(clinicSlug).toBeTruthy();
  });
});

test('a stranger cannot open another owner’s pet', async ({ page, browser }) => {
  test.setTimeout(300_000); // may wait out the registration rate limit
  const a = uniqueEmail();
  await registerInUi(page, { firstName: 'Ana', lastName: 'Owner', email: a, password: 'E2e-Sup3r-Secret!' });
  await page.goto('/pets/new');
  await page.getByLabel('Name').fill('Private Pet');
  await page.getByLabel('Species').selectOption('CAT');
  await page.getByRole('textbox', { name: 'Date of birth' }).fill('2022-01-01');
  await page.getByRole('button', { name: 'Add pet' }).click();
  await page.waitForURL(/\/pets\/[0-9a-f-]{36}$/);
  const url = page.url();

  const other = await browser.newContext();
  const p2 = await other.newPage();
  await registerInUi(p2, { firstName: 'Sam', lastName: 'Stranger', email: uniqueEmail(), password: 'E2e-Sup3r-Secret!' });
  await p2.goto(url);
  await expect(p2.getByText(/not found|doesn’t exist|don’t have access/i).first()).toBeVisible();
  await expect(p2.getByText('Private Pet')).toHaveCount(0);
  await other.close();
});
