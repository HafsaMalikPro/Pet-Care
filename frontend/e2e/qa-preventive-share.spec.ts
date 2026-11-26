import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { BASE, signInUi } from './helpers';

/**
 * Preventive care and vet share links, through the UI against the real API (QA environment).
 * Run: QA_ACCOUNTS=<qa-accounts.json> E2E_CHANNEL=chrome npx playwright test e2e/qa-preventive-share.spec.ts
 */
const ACCOUNTS = process.env.QA_ACCOUNTS;
test.skip(!ACCOUNTS, 'QA_ACCOUNTS (output of scripts/qa-seed.ts) is required');
const qa = ACCOUNTS ? (JSON.parse(readFileSync(ACCOUNTS, 'utf8')) as { password: string; pets: Record<string, string> }) : null;
test.describe.configure({ timeout: 3 * 60_000 });

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto('/login');
  await signInUi(page, email, qa!.password);
}
const day = (msAgo: number) => new Date(Date.now() - msAgo).toISOString().slice(0, 10);

test('preventive care: an overdue plan shows on the dashboard, recording a dose clears it, and a double dose is caught', async ({ page }) => {
  await signIn(page, 'qa.amelia@qa.petcare.test');
  await page.goto(`/preventive-care?pet=${qa!.pets.max}`);
  const product = `Milbemax ${Date.now().toString().slice(-5)}`;
  await page.getByRole('button', { name: 'Add plan' }).first().click();
  const add = page.getByRole('dialog');
  await add.getByLabel('Product').fill(product);
  await add.getByLabel('How often').selectOption('30');
  await add.getByLabel('Last given (optional)').fill(day(40 * 86_400_000));
  await add.getByRole('button', { name: 'Save' }).click();
  const card = page.getByTestId('preventive-plan').filter({ hasText: product });
  await expect(card.getByText('Overdue')).toBeVisible();

  await page.goto('/dashboard');
  await expect(page.getByTestId('preventive-due').getByText(new RegExp(`Max: Deworming`))).toBeVisible();
  await expect(page.getByTestId('preventive-due').getByText(/overdue since/).first()).toBeVisible();

  await page.goto(`/preventive-care?pet=${qa!.pets.max}`);
  await card.getByRole('button', { name: 'Record dose' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Record dose' }).click();
  await expect(card.getByText('Up to date')).toBeVisible();

  // A second dose straight away is questioned, not silently recorded.
  await card.getByRole('button', { name: 'Record dose' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Record dose' }).click();
  const warn = page.getByRole('dialog', { name: 'A dose was already recorded' });
  await expect(warn).toBeVisible();
  await warn.getByRole('button', { name: 'Cancel' }).click();
  await card.getByRole('button', { name: /History/ }).click();
  await expect(card.getByRole('list', { name: 'Dose history' }).getByRole('listitem')).toHaveCount(2); // the pre-plan dose and today's
  await page.reload();
  await expect(page.getByTestId('preventive-plan').filter({ hasText: product }).getByText('Up to date')).toBeVisible();
});

test('share with any vet: the link works without an account, hides contact details, and stops when revoked', async ({ page, browser }) => {
  await signIn(page, 'qa.amelia@qa.petcare.test');
  await page.goto(`/pets/${qa!.pets.bella}?tab=sharing`);
  await page.getByRole('tab', { name: /Sharing/ }).click();
  const box = page.getByTestId('vet-share-links');
  const label = `Dr Patel ${Date.now().toString().slice(-4)}`;
  await box.getByLabel('Who is it for? (optional)').fill(label);
  await box.getByRole('button', { name: 'Create link' }).click();
  const url = (await box.getByTestId('fresh-share-link').locator('code').textContent())!.trim();
  expect(url).toMatch(new RegExp(`^${BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/shared/[A-Za-z0-9_-]{43}$`));

  const vet = await browser.newContext(); // no PetCare account, no cookies
  const v = await vet.newPage();
  await v.goto(url);
  await expect(v.getByTestId('shared-pet-name')).toHaveText('Bella');
  await expect(v.getByTestId('shared-allergies')).toBeVisible();
  await expect(v.getByText('qa.amelia@qa.petcare.test')).toHaveCount(0);
  expect(await v.locator('meta[name="robots"]').getAttribute('content')).toContain('noindex');

  await page.reload();
  await page.getByRole('tab', { name: /Sharing/ }).click();
  const row = page.getByTestId('vet-share-links').getByRole('listitem').filter({ hasText: label });
  await expect(row.getByText(/Opened 1 time/)).toBeVisible();
  await row.getByRole('button', { name: 'Revoke' }).click();
  await page.getByRole('dialog', { name: 'Revoke this link?' }).getByRole('button', { name: 'Revoke' }).click();
  await expect(row.getByText('Revoked')).toBeVisible();

  await v.reload();
  await expect(v.getByRole('heading', { name: 'This link is not available' })).toBeVisible();
  await vet.close();
});
