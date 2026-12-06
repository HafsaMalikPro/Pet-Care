import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { collectRoutes, RouteInfo, routeKey } from '../route-inventory';
import { getMetadataStorage } from 'class-validator';
import { synthesizeBody } from '../request-bodies';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { defaultMetadataStorage } = require('class-transformer/cjs/storage') as typeof import('class-transformer/types/storage');
import { PUBLIC_ROUTES, STEP_UP_REQUIRED } from '../authz-policy';
import { auth, clinicHeaders, createClinic, createTestApp, registerUser, TestClinic, TestUser } from '../utils';

/**
 * Route-level authorization sweep (Phase 4, docs/API_TEST_MATRIX.md).
 * Reads every route from the running application, so a new route is covered (or fails a "classified" check) automatically.
 */

/** Fills route parameters. UUID params get random UUIDs (the sweeps here never depend on the target existing). */
const PARAM_SAMPLES: Record<string, string> = { kind: 'species', key: 'sample_key', code: 'DOG', action: 'confirm', token: 'sample-token', slug: 'sample-slug', version: '1' };
export function fillPath(path: string, ids: Record<string, string> = {}): string {
  return path.replace(/:([A-Za-z]+)/g, (_, name: string) => ids[name] ?? PARAM_SAMPLES[name] ?? randomUUID());
}

describe('Route authorization sweep', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let routes: RouteInfo[];
  let user: TestUser;
  let clinic: TestClinic;
  const http = () => request(app.getHttpServer());
  const send = (r: RouteInfo, path: string, headers: Record<string, string>) => {
    const m = r.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
    const req = http()[m](`/api/v1${path}`).set(headers);
    return r.method === 'GET' || r.method === 'DELETE' ? req : req.send(synthesizeBody(r.bodyType));
  };

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    routes = collectRoutes(app);
    user = await registerUser(app, { prefix: 'sweep' });
    clinic = await createClinic(app);
  });
  afterAll(async () => {
    await app?.close();
  });

  describe('inventory invariants', () => {
    it('has unique routes', () => {
      const keys = routes.map(routeKey);
      expect(new Set(keys).size).toBe(keys.length);
      expect(routes.length).toBeGreaterThan(300);
    });

    it('uses a unique class name for every request body DTO (Swagger keys schemas by name)', () => {
      const byName = new Map<string, Set<object>>();
      const seen = new Set<object>();
      // Walk nested DTOs too (@ValidateNested + @Type), which Swagger also registers by class name.
      const visit = (cls: object) => {
        if (seen.has(cls)) return;
        seen.add(cls);
        const name = (cls as { name: string }).name;
        byName.set(name, (byName.get(name) ?? new Set()).add(cls));
        for (const m of getMetadataStorage().getTargetValidationMetadatas(cls as never, '', true, false)) {
          if (m.type !== 'nestedValidation') continue;
          const t = defaultMetadataStorage.findTypeMetadata(cls as never, m.propertyName)?.typeFunction?.() as object | undefined;
          if (t) visit(t);
        }
      };
      for (const r of routes) if (r.bodyType) visit(r.bodyType);
      expect([...byName].filter(([, classes]) => classes.size > 1).map(([n]) => n)).toEqual([]);
    });

    it('exposes exactly the reviewed public routes', () => {
      expect(routes.filter((r) => r.public).map(routeKey).sort()).toEqual(PUBLIC_ROUTES);
    });

    it('protects every /admin route with platform permissions', () => {
      const unprotected = routes.filter((r) => r.path.startsWith('/admin/') && !r.platform?.length).map(routeKey);
      expect(unprotected).toEqual([]);
    });

    it('scopes every /clinic route to a clinic membership', () => {
      const unscoped = routes.filter((r) => r.path.startsWith('/clinic/') && r.clinic === null).map(routeKey);
      expect(unscoped).toEqual([]);
    });

    it('requires step-up on exactly the reviewed sensitive routes', () => {
      expect(routes.filter((r) => r.stepUp).map(routeKey).sort()).toEqual(STEP_UP_REQUIRED);
    });
  });

  it('rejects every non-public route without credentials (401)', async () => {
    const wrong: string[] = [];
    for (const r of routes.filter((x) => !x.public)) {
      const res = await send(r, fillPath(r.path), {});
      if (res.status !== 401) wrong.push(`${routeKey(r)} → ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('rejects an invalid or forged bearer token on every non-public route (401)', async () => {
    const forged = { Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.invalid' };
    const wrong: string[] = [];
    for (const r of routes.filter((x) => !x.public)) {
      const res = await send(r, fillPath(r.path), forged);
      if (res.status !== 401) wrong.push(`${routeKey(r)} → ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('denies every platform-administration route to an ordinary signed-in user (403)', async () => {
    const wrong: string[] = [];
    for (const r of routes.filter((x) => x.platform?.length)) {
      const res = await send(r, fillPath(r.path), auth(user));
      if (res.status !== 403) wrong.push(`${routeKey(r)} → ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('denies every clinic-scoped route to a user who is not a member of that clinic (403)', async () => {
    const wrong: string[] = [];
    for (const r of routes.filter((x) => x.clinic !== null)) {
      const res = await send(r, fillPath(r.path, { clinicId: clinic.clinicId }), { ...auth(user), 'X-Clinic-Id': clinic.clinicId });
      if (res.status !== 403) wrong.push(`${routeKey(r)} → ${res.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it('requires a clinic context on every clinic-scoped route (400 CLINIC_CONTEXT_REQUIRED)', async () => {
    const wrong: string[] = [];
    for (const r of routes.filter((x) => x.clinic !== null && !x.path.includes(':clinicId'))) {
      const res = await send(r, fillPath(r.path), auth(clinic.admin));
      if (res.status !== 400 || res.body.error?.code !== 'CLINIC_CONTEXT_REQUIRED') wrong.push(`${routeKey(r)} → ${res.status} ${res.body.error?.code ?? ''}`);
    }
    expect(wrong).toEqual([]);
  });

  it('lets clinic staff of one clinic reach no other clinic through the header (403)', async () => {
    const other = await createClinic(app);
    const wrong: string[] = [];
    for (const r of routes.filter((x) => x.clinic !== null)) {
      const res = await send(r, fillPath(r.path, { clinicId: clinic.clinicId }), clinicHeaders({ admin: other.admin, clinicId: clinic.clinicId }));
      if (res.status !== 403) wrong.push(`${routeKey(r)} → ${res.status}`);
    }
    expect(wrong).toEqual([]);
    void prisma;
  });
});
