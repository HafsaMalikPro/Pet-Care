import { type APIRequestContext, expect, request } from '@playwright/test';
import { createHmac } from 'crypto';
import { promises as fs } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

export const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
/** API origin. Same as BASE with the dev rewrite; set E2E_API_URL to test the production topology (browser → API directly). */
export const API = process.env.E2E_API_URL ?? BASE;
export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'DemoPassword123';
export const uniqueEmail = () => `e2e.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@test.petcare.local`;

/**
 * Platform admins must use two-factor authentication in production (ADMIN_MFA_REQUIRED). For production-mode runs
 * the seeder enrols the demo admin and records the TOTP secret; pass it as E2E_ADMIN_TOTP_SECRET.
 */
export const ADMIN_TOTP_SECRET = process.env.E2E_ADMIN_TOTP_SECRET ?? '';
let lastTotpStep = 0;
/** A TOTP code from a 30-second step not used before (the server rejects a reused step). */
export async function freshTotp(secretB32: string): Promise<string> {
  let step = Math.floor(Date.now() / 30_000);
  if (step <= lastTotpStep) { await new Promise((r) => setTimeout(r, (lastTotpStep + 1) * 30_000 - Date.now() + 250)); step = lastTotpStep + 1; }
  lastTotpStep = step;
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0; const bytes: number[] = [];
  for (const ch of secretB32.replace(/=+$/, '').toUpperCase()) { value = (value << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8; } }
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}

/** Production-like stacks send real email over SMTP; E2E_MAILPIT_URL reads it from Mailpit's API. */
async function mailpitEmail(base: string, to: string, subject: RegExp, until: number) {
  while (Date.now() < until) {
    const list = (await (await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}&limit=20`)).json()) as { messages: { ID: string; Subject: string }[] };
    const hit = (list.messages ?? []).find((m) => subject.test(m.Subject));
    if (hit) {
      const m = (await (await fetch(`${base}/api/v1/message/${hit.ID}`)).json()) as { Subject: string; Text: string };
      return { to, subject: m.Subject, text: m.Text };
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No email to ${to} matching ${subject} in Mailpit`);
}

/** Reads the newest email to `to`: from Mailpit (E2E_MAILPIT_URL) or the API's "log" email driver (development/CI). */
export async function waitForEmail(to: string, subject: RegExp, timeoutMs = 30_000) {
  if (process.env.E2E_MAILPIT_URL) return mailpitEmail(process.env.E2E_MAILPIT_URL, to, subject, Date.now() + timeoutMs);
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
  const login = await apiLogin(anon, '/api/v1/auth/login', { email, password: DEMO_PASSWORD });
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
 * Registers through the real UI, verifies the emailed link and signs in, like a real user (registration creates no
 * session). Registration is rate limited (10/min per IP); wait and retry when the form reports it.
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
      page.getByRole('heading', { name: 'Check your email' }).waitFor({ timeout: 30_000 }).then(() => 'ok' as const),
      page.getByText('Too many requests. Please wait a minute and try again.').waitFor({ timeout: 30_000 }).then(() => 'throttled' as const),
    ]);
    if (outcome === 'ok') {
      const mail = await waitForEmail(u.email, /verify/i);
      await page.goto(`/verify-email?token=${/token=([^\s&]+)/.exec(mail.text)![1]}`);
      await page.getByRole('link', { name: 'Sign in' }).click();
      await signInUi(page, u.email, u.password);
      await page.waitForURL(/\/onboarding|\/dashboard/, { timeout: 30_000 });
      return;
    }
    await page.waitForTimeout(61_000);
  }
  throw new Error('registration stayed rate limited');
}

/**
 * Fills and submits the sign-in form already on screen. Sign-in is rate limited (10/min per IP); like a real user,
 * wait out the limit and retry instead of loosening it for tests.
 */
export async function signInUi(page: import('@playwright/test').Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.getByRole('button', { name: 'Sign in' }).click();
    const outcome = await Promise.race([
      page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 }).then(() => 'ok' as const),
      page.getByText(/Too many requests/i).waitFor({ timeout: 30_000 }).then(() => 'throttled' as const),
      page.getByLabel('Authentication code').waitFor({ timeout: 30_000 }).then(() => 'mfa' as const),
    ]);
    if (outcome === 'ok') return;
    if (outcome === 'mfa') {
      if (!ADMIN_TOTP_SECRET) throw new Error(`${email} requires two-factor authentication: set E2E_ADMIN_TOTP_SECRET`);
      await page.getByLabel('Authentication code').fill(await freshTotp(ADMIN_TOTP_SECRET));
      continue;
    }
    await page.waitForTimeout(61_000);
  }
  throw new Error('sign-in stayed rate limited');
}

/** API sign-in that honours the real rate limit (Retry-After) instead of loosening it for tests. */
export async function apiLogin(api: APIRequestContext, url: string, data: { email: string; password: string }, headers: Record<string, string> = {}) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await api.post(url, { data, headers });
    if (r.status() !== 429) return r;
    await new Promise((res) => setTimeout(res, (Number(r.headers()['retry-after'] ?? 30) + 1) * 1000));
  }
  throw new Error('sign-in kept being rate limited');
}
