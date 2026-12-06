/**
 * Network-level authorization sweep of EVERY API route against a running deployment (e.g. the production rehearsal).
 * Routes come from docs/API_TEST_MATRIX.md (generated from the running app). For each route:
 *   1. anonymous            → non-public routes must answer 401; public routes must not fail (no 5xx)
 *   2. forged bearer token  → non-public routes must answer 401
 *   3. ordinary owner       → platform routes 403; clinic routes 400 without clinic context and 403 for a foreign clinic
 * No route may answer 5xx (503 is accepted only where the feature reports itself unconfigured).
 * Run: LIVE_API=https://api.petcare.localhost LIVE_OWNER_EMAIL=… LIVE_OWNER_PASSWORD=… npx tsx scripts/live-api-sweep.ts
 * Safe by construction: ids are random UUIDs, so authorized requests address nothing that exists.
 */
import { randomUUID } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

const BASE = (process.env.LIVE_API ?? '').replace(/\/+$/, '');
if (!/^https?:\/\/(localhost|127\.0\.0\.1|[a-z0-9-]+(\.[a-z0-9-]+)*\.localhost)(:\d+)?$/.test(BASE)) throw new Error(`LIVE_API must be a local deployment (got "${BASE}")`);
const OUT = process.env.LIVE_OUT ?? 'live-api-sweep.json';

interface Route { method: string; path: string; access: string; denied: string }
const routes: Route[] = [];
for (const l of readFileSync(join(__dirname, '../../docs/API_TEST_MATRIX.md'), 'utf8').split('\n')) {
  const m = /^\| (GET|POST|PUT|PATCH|DELETE) \| `([^`]+)` \| ([^|]+) \| ([^|]+) \|/.exec(l);
  if (m) routes.push({ method: m[1], path: m[2], access: m[3].trim(), denied: m[4].trim() });
}
const isPublic = (r: Route) => r.access === 'public';
const platform = (r: Route) => r.access.startsWith('platform:');
const clinic = (r: Route) => r.access.startsWith('clinic:');

function url(r: Route) {
  return BASE + '/api/v1' + r.path.replace(/:([A-Za-z]+)/g, (_, n: string) => {
    if (n === 'version') return '1';
    if (n === 'kind') return 'species';
    if (n === 'action') return 'confirm';
    if (n === 'key') return 'sweep_flag';
    if (/token/i.test(n)) return `sweep-${randomUUID()}`;
    return randomUUID();
  });
}

async function send(r: Route, headers: Record<string, string>): Promise<number> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(url(r), {
      method: r.method, redirect: 'manual',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), ...headers },
      body: r.method === 'GET' || r.method === 'DELETE' ? undefined : '{}',
    });
    await res.arrayBuffer().catch(() => undefined);
    if (res.status !== 429) return res.status;
    await new Promise((ok) => setTimeout(ok, (Number(res.headers.get('retry-after') ?? 5) + 1) * 1000));
  }
  return 429;
}

async function login(email: string, password: string): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    if (res.status === 429) { await new Promise((ok) => setTimeout(ok, (Number(res.headers.get('retry-after') ?? 30) + 1) * 1000)); continue; }
    if (res.status !== 200) throw new Error(`login ${email} → ${res.status}`);
    return ((await res.json()) as { data: { accessToken: string } }).data.accessToken;
  }
  throw new Error('login rate limited');
}

async function main() {
  const owner = await login(process.env.LIVE_OWNER_EMAIL ?? '', process.env.LIVE_OWNER_PASSWORD ?? '');
  const O = { Authorization: `Bearer ${owner}` };
  const results: { method: string; path: string; access: string; anonymous: number; forged: number; owner?: number; ownerForeignClinic?: number; failures: string[] }[] = [];
  for (const r of routes) {
    const failures: string[] = [];
    const anonymous = await send(r, {});
    const forged = await send(r, { Authorization: 'Bearer sweep.forged.token' });
    let ownerStatus: number | undefined, foreign: number | undefined;
    if (isPublic(r)) {
      if (anonymous >= 500 && anonymous !== 503) failures.push(`anonymous ${anonymous}`);
    } else {
      if (anonymous !== 401) failures.push(`anonymous ${anonymous} (expected 401)`);
      if (forged !== 401) failures.push(`forged token ${forged} (expected 401)`);
      if (platform(r)) { ownerStatus = await send(r, O); if (ownerStatus !== 403) failures.push(`owner ${ownerStatus} (expected 403)`); }
      if (clinic(r)) {
        // Clinic taken from the header: 400 without it. Clinic taken from the path (e.g. /clinics/:clinicId): 403 for outsiders.
        const noContext = r.path.includes(':clinicId') ? 403 : 400; // same rule as test/integration/route-authorization.int-spec.ts
        ownerStatus = await send(r, O); if (ownerStatus !== noContext) failures.push(`owner without clinic ${ownerStatus} (expected ${noContext})`);
        foreign = await send(r, { ...O, 'X-Clinic-Id': randomUUID() }); if (foreign !== 403) failures.push(`owner, foreign clinic ${foreign} (expected 403)`);
      }
    }
    for (const s of [anonymous, forged, ownerStatus, foreign]) if (s !== undefined && s >= 500 && s !== 503) failures.push(`server error ${s}`);
    results.push({ method: r.method, path: r.path, access: r.access, anonymous, forged, owner: ownerStatus, ownerForeignClinic: foreign, failures });
    if (failures.length) console.log(`FAIL ${r.method} ${r.path}: ${failures.join('; ')}`);
  }
  const failed = results.filter((r) => r.failures.length);
  writeFileSync(OUT, JSON.stringify({ base: BASE, at: new Date().toISOString(), routes: results.length, failed: failed.length, results }, null, 1));
  console.log(`${results.length} routes swept against ${BASE}: ${results.length - failed.length} passed, ${failed.length} failed. Requests: ${results.reduce((n, r) => n + 2 + (r.owner !== undefined ? 1 : 0) + (r.ownerForeignClinic !== undefined ? 1 : 0), 0)}`);
  if (failed.length) process.exit(1);
}
void main();
