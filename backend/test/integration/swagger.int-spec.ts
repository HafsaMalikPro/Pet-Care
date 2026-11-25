import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { buildOpenApiDocument } from '../../src/setup-app';
import { applyOperationSummaries, OPERATION_SUMMARIES } from '../../src/swagger/operation-summaries';
import { createTestApp } from '../utils';

/** The published API contract: every operation is summarised, routes match the document, no payment surface. */
describe('OpenAPI document', () => {
  let app: INestApplication;
  beforeAll(async () => ({ app } = await createTestApp()));
  afterAll(() => app.close());

  it('gives every operation a summary, and the summary map has no stale entries', () => {
    const doc = buildOpenApiDocument(app);
    const { missing, stale } = applyOperationSummaries(doc);
    expect(missing).toEqual([]);
    expect(stale).toEqual([]);
    const ops = Object.values(doc.paths).flatMap((p) => Object.values(p).filter((o) => o && typeof o === 'object' && 'responses' in o));
    expect(ops.length).toBeGreaterThanOrEqual(300);
    for (const s of Object.values(OPERATION_SUMMARIES)) expect(s.length).toBeLessThanOrEqual(120);
  });

  it('documents the native-client and realtime endpoints and exposes no payment operations', () => {
    const paths = Object.keys(buildOpenApiDocument(app).paths);
    for (const p of ['/api/v1/auth/token', '/api/v1/auth/token/refresh', '/api/v1/auth/token/revoke', '/api/v1/auth/socket-ticket']) expect(paths).toContain(p);
    expect(paths.filter((p) => /payment|checkout|refund|stripe|paypal|jazzcash|easypaisa|webhook/i.test(p))).toEqual([]);
  });

  it('every documented operation is routed (no phantom docs)', async () => {
    const doc = buildOpenApiDocument(app);
    const uuid = '00000000-0000-4000-8000-000000000000';
    const unrouted: string[] = [];
    for (const [path, item] of Object.entries(doc.paths)) {
      for (const m of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        if (!item[m] || path.endsWith('/auth/google/callback') || path.endsWith('/auth/google')) continue;
        const r = await request(app.getHttpServer())[m](path.replace(/\{[^}]+\}/g, uuid)).send({});
        if (r.status === 404 && /^Cannot /.test(r.body?.error?.message ?? '')) unrouted.push(`${m.toUpperCase()} ${path}`);
      }
    }
    expect(unrouted).toEqual([]);
  });
});
