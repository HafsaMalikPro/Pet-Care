import { expect, request, test, type Page } from '@playwright/test';
import { execFileSync } from 'child_process';
import { createHash, randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { API, apiLogin, BASE, signInUi } from './helpers';

/**
 * Approved features, through the UI against the real API (QA environment): message attachments (with an interrupted
 * upload), AI record import review, and drug-interaction warnings at prescribing.
 * AI extraction needs ANTHROPIC_API_KEY, which QA does not have: the test checks the "not configured" answer, then
 * reviews an import inserted into the QA database (QA_DB_URL). Interaction data is synthetic and inserted the same
 * way, standing in for a licensed, reviewed source; it is deactivated afterwards.
 * Run: QA_ACCOUNTS=<qa-accounts.json> E2E_CHANNEL=chrome npx playwright test e2e/qa-approved-features.spec.ts
 */
const ACCOUNTS = process.env.QA_ACCOUNTS;
const QA_DB = process.env.QA_DB_URL ?? 'postgresql://macbookair@localhost:5432/petcare_qa';
test.skip(!ACCOUNTS, 'QA_ACCOUNTS (output of scripts/qa-seed.ts) is required');
const qa = ACCOUNTS ? (JSON.parse(readFileSync(ACCOUNTS, 'utf8')) as { password: string; pets: Record<string, string>; clinics: Record<string, string> }) : null;
test.describe.configure({ timeout: 3 * 60_000, mode: 'serial' });
const sql = (q: string) => execFileSync('psql', [QA_DB, '-v', 'ON_ERROR_STOP=1', '-tAc', q], { encoding: 'utf8' }).trim();
// 1×1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto('/login');
  await signInUi(page, email, qa!.password);
}
async function staffApi(email: string) {
  const ctx = await request.newContext({ baseURL: API });
  const token = (await (await apiLogin(ctx, '/api/v1/auth/login', { email, password: qa!.password })).json()).data.accessToken as string;
  return { ctx, H: { Authorization: `Bearer ${token}`, 'X-Clinic-Id': qa!.clinics.riverside } };
}

test('an owner attaches a photo (upload interrupted once), sends it, and the clinic downloads the identical file', async ({ page }) => {
  await signIn(page, 'qa.rahul@qa.petcare.test');
  await page.goto('/messages');
  let aborted = 0;
  await page.route('**/files/**', (route) => {
    if (route.request().method() === 'PUT' && aborted < 1) { aborted++; return route.abort('internetdisconnected'); }
    return route.continue();
  });
  const name = `rash-${Date.now().toString().slice(-6)}.png`;
  await page.getByLabel('Attach files').setInputFiles({ name, mimeType: 'image/png', buffer: PNG });
  const chip = page.getByTestId('attachment-draft').filter({ hasText: name });
  await expect(chip).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
  expect(aborted).toBe(1); // the dropped transfer was retried automatically
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('message-attachment').filter({ hasText: name })).toBeVisible({ timeout: 20_000 });

  const { ctx, H } = await staffApi('qa.tom@qa.petcare.test');
  const inbox = (await (await ctx.get('/api/v1/clinic/conversations', { headers: H })).json()).data as { id: string; subject: string }[];
  const conv = inbox.find((c) => /Milo/.test(c.subject))!;
  const thread = (await (await ctx.get(`/api/v1/clinic/conversations/${conv.id}`, { headers: H })).json()).data as { messages: { attachments: { id: string; fileName: string }[] }[] };
  const att = thread.messages.flatMap((m) => m.attachments ?? []).find((a) => a.fileName === name)!;
  expect(att).toBeTruthy();
  const link = (await (await ctx.get(`/api/v1/clinic/conversations/${conv.id}/attachments/${att.id}/download`, { headers: H })).json()).data as { url: string };
  const file = await ctx.get(link.url);
  expect(createHash('sha256').update(await file.body()).digest('hex')).toBe(createHash('sha256').update(PNG).digest('hex'));
  // Another clinic's staff cannot fetch it.
  expect((await ctx.get(`/api/v1/clinic/conversations/${conv.id}/attachments/${att.id}/download`, { headers: { ...H, 'X-Clinic-Id': randomUUID() } })).status()).toBeGreaterThanOrEqual(403);
  await ctx.dispose();
});

test('AI import: unavailable without a key; a pending import is reviewed, corrected and confirmed, and only then recorded', async ({ page }) => {
  await signIn(page, 'qa.amelia@qa.petcare.test');
  const pet = qa!.pets.bella;
  await page.goto(`/medical-records?pet=${pet}`);
  await page.getByRole('tab', { name: 'Import with AI' }).click();
  await expect(page.getByText(/Nothing is added until you confirm it/)).toBeVisible();
  const doc = sql(`select d.id from medical_documents d join document_versions v on v."documentId" = d.id where d."petId" = '${pet}' and d.status = 'AVAILABLE' and d."deletedAt" is null and v."mimeType" = 'application/pdf' limit 1`);
  test.skip(!doc, 'Bella has no PDF document in QA');
  await page.getByLabel('Document to import').selectOption(doc);
  await page.getByRole('button', { name: /Find entries/ }).click();
  await expect(page.getByText(/not configured on this PetCare deployment/)).toBeVisible();

  const owner = sql(`select "primaryOwnerId" from pets where id = '${pet}'`);
  const vaccine = `E2E Leptospirosis ${Date.now().toString().slice(-5)}`;
  const imp = randomUUID();
  sql(`insert into record_imports (id, "petId", "documentId", "requestedById", status, model, "updatedAt", "completedAt") values ('${imp}', '${pet}', '${doc}', '${owner}', 'READY_FOR_REVIEW', 'e2e-fixture', now(), now());
       insert into import_suggestions (id, "importId", kind, data, "sourceExcerpt", "updatedAt") values (gen_random_uuid(), '${imp}', 'VACCINATION', '{"vaccineName": "${vaccine}"}', 'Lepto booster given 05/03/2024', now())`);
  const before = Number(sql(`select count(*) from vaccinations where "petId" = '${pet}' and "vaccineName" = '${vaccine}'`));
  await page.reload();
  await page.getByRole('tab', { name: 'Import with AI' }).click();
  const card = page.getByTestId('import-suggestion').filter({ hasText: 'Lepto booster given 05/03/2024' });
  await expect(card).toHaveAttribute('data-status', 'PENDING');
  await expect(card.getByRole('button', { name: /Confirm and add/ })).toBeDisabled(); // the date is missing
  expect(Number(sql(`select count(*) from vaccinations where "petId" = '${pet}' and "vaccineName" = '${vaccine}'`))).toBe(before);
  await card.getByLabel('Given on').fill('2024-03-05');
  await card.getByRole('button', { name: /Confirm and add/ }).click();
  await expect(page.getByTestId('import-suggestion').filter({ hasText: 'Lepto booster given 05/03/2024' })).toHaveAttribute('data-status', 'CONFIRMED', { timeout: 15_000 });
  expect(sql(`select "verificationStatus" || '|' || (notes like '%confirmed by the owner%')::text from vaccinations where "petId" = '${pet}' and "vaccineName" = '${vaccine}'`)).toBe('OWNER_REPORTED|true');
});

test('a vet sees reviewed interaction warnings with their source, must give a reason, and the prescription records it', async ({ page }) => {
  const src = randomUUID();
  const run = Date.now().toString().slice(-6);
  sql(`insert into drug_interaction_sources (id, name, version, "licenceReference", licensee, "effectiveDate", "importedById", "updatedAt") values ('${src}', 'E2E synthetic source', 'v${run}', 'E2E-LICENCE', 'PetCare QA', now(), gen_random_uuid(), now());
       insert into drug_interactions (id, "sourceId", "substanceA", "substanceB", severity, species, summary, management, citation, "reviewStatus", "importedById", "reviewedById", "reviewerName", "reviewerCredentials", "reviewedAt", "updatedAt")
       values (gen_random_uuid(), '${src}', 'examplomycin', 'testazepam', 'MAJOR', '{}', 'Synthetic: combined use raises the example marker.', 'Synthetic: monitor.', 'Synthetic Formulary §1.1', 'APPROVED', gen_random_uuid(), gen_random_uuid(), 'Dr E2E Reviewer', 'DVM (test)', now(), now())`);
  try {
    await signIn(page, 'qa.priya@qa.petcare.test');
    const { ctx, H } = await staffApi('qa.priya@qa.petcare.test');
    const consults = (await (await ctx.get('/api/v1/clinic/consultations?pageSize=5', { headers: H })).json()).data as { id: string }[];
    await ctx.dispose();
    test.skip(!consults.length, 'no consultations in QA');
    await page.goto(`/clinic/consultations/${consults[0].id}`);
    await page.getByRole('button', { name: 'Add prescription' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Medication name').fill('Testazepam');
    await dialog.getByLabel('Dosage').fill('As directed');
    await dialog.getByRole('button', { name: /Add another medication/ }).click();
    await dialog.getByLabel('Medication name').nth(1).fill('Examplomycin');
    await dialog.getByLabel('Dosage').nth(1).fill('As directed');
    await dialog.getByRole('button', { name: 'Issue prescription' }).click();
    const warning = dialog.getByTestId('interaction-warning');
    await expect(warning).toContainText('Major: Testazepam + Examplomycin');
    await expect(warning).toContainText(`E2E synthetic source v${run} · Synthetic Formulary §1.1 · Reviewed by Dr E2E Reviewer, DVM (test)`);
    await expect(dialog.getByText(/do not replace clinical judgement/)).toBeVisible();
    const issue = dialog.getByRole('button', { name: 'Issue despite warnings' });
    await expect(issue).toBeDisabled();
    await dialog.getByLabel('Reason for overriding interaction warnings').fill('E2E: benefit outweighs the risk, monitoring arranged.');
    await issue.click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    expect(sql(`select "interactionCheck"->'acknowledgement'->>'reason' from prescriptions where "interactionCheck"->'warnings'->0->'source'->>'version' = 'v${run}'`)).toBe('E2E: benefit outweighs the risk, monitoring arranged.');
  } finally {
    sql(`update drug_interaction_sources set "isActive" = false where id = '${src}'`);
  }
});
