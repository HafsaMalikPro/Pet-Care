import { LegacyRouteConverter } from '@nestjs/core/router/legacy-route-converter';
import request from 'supertest';
import { createTestApp } from '../utils';

/** Startup hygiene: no route or middleware path relies on the legacy wildcard syntax that Express 5 rejects. */
describe('Application startup', () => {
  it('registers every route and middleware without legacy-route conversion warnings, and middleware runs on all routes', async () => {
    const converter = LegacyRouteConverter as unknown as { printWarning: (...a: unknown[]) => void };
    const original = converter.printWarning;
    const warned: unknown[][] = [];
    converter.printWarning = (...a: unknown[]) => { warned.push(a); };
    try {
      const { app } = await createTestApp();
      try {
        expect(warned).toEqual([]);
        // Request-id and CSRF-cookie middleware still apply, including to deep and unknown paths.
        for (const path of ['/api/v1/health/live', '/api/v1/clinics', '/api/v1/does/not/exist']) {
          const r = await request(app.getHttpServer()).get(path);
          expect(r.headers['x-request-id']).toBeTruthy();
          expect(String(r.headers['set-cookie'] ?? '')).toContain('pc_csrf=');
        }
      } finally {
        await app.close();
      }
    } finally {
      converter.printWarning = original;
    }
  });
});
