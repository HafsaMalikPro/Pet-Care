import { expect, request, test, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { BASE, signInUi } from './helpers';

/**
 * Reliability under failure, through the UI against the real API (QA environment): messages survive a dropped
 * connection and are stored once; delivery status reaches "Read"; an interrupted upload resumes; vaccination proof.
 * Run: QA_ACCOUNTS=<qa-accounts.json> E2E_CHANNEL=chrome npx playwright test e2e/qa-reliability.spec.ts
 */
const ACCOUNTS = process.env.QA_ACCOUNTS;
test.skip(!ACCOUNTS, 'QA_ACCOUNTS (output of scripts/qa-seed.ts) is required');
const qa = ACCOUNTS ? (JSON.parse(readFileSync(ACCOUNTS, 'utf8')) as { password: string; pets: Record<string, string>; clinics: Record<string, string> }) : null;
test.describe.configure({ timeout: 3 * 60_000 });

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto('/login');
  await signInUi(page, email, qa!.password);
}

test('a message sent while offline is kept, goes out automatically once online, is stored once, and shows Read after the clinic opens it', async ({ page, context }) => {
  await signIn(page, 'qa.rahul@qa.petcare.test');
  await page.goto('/messages');
  const text = `Offline question ${Date.now().toString().slice(-6)}`;
  await page.getByLabel('Message').fill(text);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Send' }).click();
  // Offline: the message is kept and queued, not lost and not reported as failed.
  const bubble = page.getByTestId('outgoing-message').filter({ hasText: text });
  await expect(bubble.getByText(/Waiting for connection/)).toBeVisible({ timeout: 10_000 });
  await context.setOffline(false);
  // Back online: it is sent automatically, exactly once.
  await expect(page.getByTestId('outgoing-message')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByText(text, { exact: true })).toHaveCount(1); // once in the thread (the list preview reads "You: …")
  await expect(page.getByTestId('message-status').last()).toContainText('Sent');

  // The clinic opens the conversation (real API, staff account).
  const staff = await request.newContext({ baseURL: BASE });
  const login = await staff.post('/api/v1/auth/login', { data: { email: 'qa.tom@qa.petcare.test', password: qa!.password } });
  const token = (await login.json()).data.accessToken as string;
  const H = { Authorization: `Bearer ${token}`, 'X-Clinic-Id': qa!.clinics.riverside };
  const inbox = (await (await staff.get('/api/v1/clinic/conversations', { headers: H })).json()).data as { id: string; subject: string }[];
  const conv = inbox.find((c) => /Milo/.test(c.subject))!;
  const thread = (await (await staff.get(`/api/v1/clinic/conversations/${conv.id}`, { headers: H })).json()).data as { messages: { body: string }[] };
  expect(thread.messages.filter((m) => m.body === text)).toHaveLength(1); // stored exactly once
  await staff.dispose();

  await page.reload();
  await expect(page.getByTestId('message-status').last()).toContainText('Read');
});

test('an upload interrupted by a dropped connection resumes with Retry and creates one document', async ({ page }) => {
  await signIn(page, 'qa.amelia@qa.petcare.test');
  await page.goto(`/pets/${qa!.pets.bella}`);
  await page.getByRole('tab', { name: 'Documents' }).click();
  const title = `X-ray report ${Date.now().toString().slice(-5)}`;
  await page.getByLabel('Title').fill(title);
  let blocked = 0;
  await page.route('**/files/**', (route) => {
    if (route.request().method() === 'PUT' && blocked < 3) { blocked++; return route.abort('internetdisconnected'); }
    return route.continue();
  });
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
  await page.getByLabel('Upload document').setInputFiles({ name: 'xray.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(page.getByRole('alert').filter({ hasText: /Upload failed/ })).toBeVisible({ timeout: 30_000 });
  expect(blocked).toBe(3); // first attempt plus two automatic retries
  await page.getByRole('button', { name: 'Retry' }).click();
  // Saved and listed exactly once, with its file (the upload box closes after success).
  const row = page.getByRole('listitem').filter({ hasText: title });
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  await expect(row.getByText(/xray\.pdf/)).toBeVisible();
  await expect(row.getByRole('button', { name: `View ${title}` })).toBeEnabled();
});

test('vaccination proof for a boarding facility shows vaccinations and nothing else', async ({ page, browser }) => {
  await signIn(page, 'qa.amelia@qa.petcare.test');
  await page.goto(`/pets/${qa!.pets.bella}`);
  await page.getByRole('tab', { name: 'Sharing' }).click();
  const box = page.getByTestId('vet-share-links');
  await box.getByLabel('Who is it for? (optional)').fill('Happy Paws Kennels');
  await box.getByLabel('What to share').selectOption('VACCINATIONS');
  await box.getByRole('button', { name: 'Create link' }).click();
  const url = (await box.getByTestId('fresh-share-link').locator('code').textContent())!.trim();
  const kennel = await browser.newContext();
  const k = await kennel.newPage();
  await k.goto(url);
  await expect(k.getByTestId('vaccination-proof')).toBeVisible();
  await expect(k.getByTestId('shared-allergies')).toHaveCount(0);
  await expect(k.getByText('Current and recent medications')).toHaveCount(0);
  await kennel.close();
});
