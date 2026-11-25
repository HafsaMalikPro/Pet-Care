import { type APIRequestContext, expect, request } from '@playwright/test';
import { promises as fs } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

export const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
/** API origin. Same as BASE with the dev rewrite; set E2E_API_URL to test the production topology (browser → API directly). */
export const API = process.env.E2E_API_URL ?? BASE;
export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'DemoPassword123';
export const uniqueEmail = () => `e2e.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@test.petcare.local`;

/** Reads the newest email to `to` written by the API's "log" email driver (development/CI only). */
export async function waitForEmail(to: string, subject: RegExp, timeoutMs = 30_000) {
  const dir = join(homedir(), '.petcare', 'mail');
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const files = (await fs.readdir(dir).catch(() => [] as string[])).sort().reverse();
    for (const f of files.slice(0, 200)) {
      const m = JSON.parse(await fs.readFile(join(dir, f), 'utf8')) as { to: string; subject: string; text: string };
      if (m.to === to && subject.test(m.subject)) return m;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No email to ${to} matching ${subject}`);
}

/** An API client acting as a clinic staff member (bearer token, tenant header). */
export async function clinicApi(email: string): Promise<{ api: APIRequestContext; clinicId: string; doctorId: string | null }> {
  const anon = await request.newContext({ baseURL: API });
  const login = await anon.post('/api/v1/auth/login', { data: { email, password: DEMO_PASSWORD } });
  expect(login.ok(), await login.text()).toBeTruthy();
  const body = await login.json();
  const token = body.data.accessToken as string;
  const clinicId = body.data.user.clinics[0].clinicId as string;
  const api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Authorization: `Bearer ${token}`, 'X-Clinic-Id': clinicId } });
  const me = await (await api.get('/api/v1/auth/me')).json();
  return { api, clinicId, doctorId: me.data.clinics.find((c: { clinicId: string }) => c.clinicId === clinicId)?.doctorId ?? null };
}

export async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text()}`).toBeTruthy();
  return (await r.json()).data as T;
}

export const isoDay = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

/**
 * Registers through the real UI. Registration is rate limited (10/min per IP); like a real user, wait and retry
 * when the form reports it, instead of loosening the limit for tests.
 */
export async function registerInUi(page: import('@playwright/test').Page, u: { firstName: string; lastName: string; email: string; password: string }) {
  await page.goto('/register');
  await page.getByLabel('First name').fill(u.firstName);
  await page.getByLabel('Last name').fill(u.lastName);
  await page.getByLabel('Email').fill(u.email);
  await page.getByLabel('Password').fill(u.password);
  await page.getByRole('checkbox').check();
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.getByRole('button', { name: 'Create account' }).click();
    const outcome = await Promise.race([
      page.waitForURL(/\/onboarding|\/dashboard/, { timeout: 30_000 }).then(() => 'ok' as const),
      page.getByText('Too many requests. Please wait a minute and try again.').waitFor({ timeout: 30_000 }).then(() => 'throttled' as const),
    ]);
    if (outcome === 'ok') return;
    await page.waitForTimeout(61_000);
  }
  throw new Error('registration stayed rate limited');
}
