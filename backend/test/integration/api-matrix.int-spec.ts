import { INestApplication } from '@nestjs/common';
import { readdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { bolaScope, NOT_SWEPT } from '../authz-policy';
import { collectRoutes, RouteInfo, routeKey } from '../route-inventory';
import { createTestApp } from '../utils';

/**
 * Generates docs/API_TEST_MATRIX.md from the running application and checks that the committed copy is current.
 * Regenerate with: WRITE_API_MATRIX=1 pnpm --filter backend exec jest --selectProjects integration -t "API test matrix"
 */
const MATRIX = join(__dirname, '../../../docs/API_TEST_MATRIX.md');
const SWEEPS = new Set(['route-authorization.int-spec.ts', 'resource-isolation.int-spec.ts', 'api-matrix.int-spec.ts']);

function testSources(): string {
  const dir = __dirname;
  const specs = readdirSync(dir).filter((f) => f.endsWith('.int-spec.ts') && !SWEEPS.has(f)).map((f) => readFileSync(join(dir, f), 'utf8'));
  // Shared helpers (createClinic, registerUser, …) make real functional calls too.
  return [...specs, readFileSync(join(dir, '../utils.ts'), 'utf8')].join('\n');
}

/** True when a functional test calls this method on this path (`http().post(\`/api/v1/...\`)`, any value for each :param). */
function referenced(sources: string, r: RouteInfo): boolean {
  const pattern = r.path.split('/').filter(Boolean).map((seg) => (seg.startsWith(':') ? '(?:\\$\\{[^}]+\\}|[A-Za-z0-9_.-]+)' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('/');
  return new RegExp(`\\.${r.method.toLowerCase()}\\(\\s*['"\`]/api/v1/${pattern}(?:[?'"\`]|$)`, 'm').test(sources);
}

function access(r: RouteInfo): string {
  if (r.public) return 'public';
  if (r.platform?.length) return `platform: ${r.platform.join(' + ')}`;
  if (r.clinic !== null) return r.clinic.length ? `clinic: ${r.clinic.join(' or ')}` : 'clinic: any member';
  return 'signed-in user';
}

export function renderMatrix(routes: RouteInfo[], sources: string): string {
  const rows = routes.map((r) => {
    const scope = bolaScope(r);
    const denied = r.public ? '—' : r.platform?.length ? '401 · 403 non-admin' : r.clinic !== null ? '401 · 403 non-member · 403 other clinic · 400 no context' : '401';
    const bola = scope === 'owner' ? '✅ stranger → 403/404' : scope === 'clinic' ? '✅ other clinic → 403/404' : NOT_SWEPT[routeKey(r)] ? `excluded: ${NOT_SWEPT[routeKey(r)]}` : '—';
    return `| ${r.method} | \`${r.path}\` | ${access(r)}${r.stepUp ? ' · step-up' : ''}${r.verifiedEmail ? ' · verified email' : ''} | ${denied} | ${bola} | ${referenced(sources, r) ? '✅' : '❌'} |`;
  });
  const total = routes.length;
  const pub = routes.filter((r) => r.public).length;
  const bola = routes.filter((r) => bolaScope(r)).length;
  const functional = routes.filter((r) => referenced(sources, r)).length;
  return [
    '# PetCare: API test matrix',
    '',
    '_Generated from the running application by `backend/test/integration/api-matrix.int-spec.ts`; the integration suite fails if this file is out of date._',
    '_Regenerate: `WRITE_API_MATRIX=1 pnpm --filter backend exec jest --selectProjects integration -t "API test matrix"`._',
    '',
    '## How each column is tested',
    '- **Denied (sweeps):** `route-authorization.int-spec.ts` calls every route. Without credentials and with a forged token every non-public route must answer 401; platform routes 403 for an ordinary user; clinic routes 403 for a non-member, 403 for another clinic\'s admin through the header, and 400 `CLINIC_CONTEXT_REQUIRED` without a clinic context. The public and step-up route lists are pinned.',
    '- **Object-level (BOLA):** `resource-isolation.int-spec.ts` creates real resources for owner A and clinic A, then sends each route a *valid* request (body synthesized from the DTO) aimed at those resources as owner B or as clinic B\'s admin. Every answer must be 403 or 404; a database fingerprint must be unchanged afterwards; and the victims must get a non-denial answer on the same reads (control).',
    '- **Functional test:** a functional integration test (outside the sweeps) calls this method on this path (static scan of `http().<method>(\`/api/v1/…\`)` calls; calls built from variables are not counted, so the figure is conservative). ❌ means only the sweeps exercise it.',
    '',
    '## Summary',
    `| Routes | Public | In an object-level sweep | With a functional test |`,
    '|---|---|---|---|',
    `| ${total} | ${pub} | ${bola} | ${functional} (${Math.round((functional / total) * 100)}%) |`,
    '',
    '## Routes',
    '| Method | Path | Access | Denied (sweeps) | Object-level (BOLA) | Functional test |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}

describe('API test matrix', () => {
  let app: INestApplication;
  beforeAll(async () => {
    ({ app } = await createTestApp());
  });
  afterAll(async () => {
    await app?.close();
  });

  it('docs/API_TEST_MATRIX.md matches the application', () => {
    const md = renderMatrix(collectRoutes(app), testSources());
    if (process.env.WRITE_API_MATRIX === '1') writeFileSync(MATRIX, md);
    let committed = '';
    try {
      committed = readFileSync(MATRIX, 'utf8');
    } catch {
      committed = '';
    }
    if (committed !== md) throw new Error('docs/API_TEST_MATRIX.md is out of date. Regenerate it with WRITE_API_MATRIX=1 (see the header of api-matrix.int-spec.ts).');
  });
});
