import { RequestMethod } from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { writeFileSync } from 'fs';
import { CLINIC_PERMISSIONS, IS_PUBLIC, PLATFORM_PERMISSIONS, REQUIRE_STEP_UP, REQUIRE_VERIFIED_EMAIL } from '../../src/common/decorators';
import { createTestApp } from '../utils';
it('dumps', async () => {
  const { app } = await createTestApp();
  const d = app.get(DiscoveryService), r = app.get(Reflector), s = app.get(MetadataScanner);
  const out: unknown[] = [];
  for (const w of d.getControllers()) {
    const proto = Object.getPrototypeOf(w.instance); const cls = w.metatype as never;
    const base = r.get<string>(PATH_METADATA, cls);
    for (const name of s.getAllMethodNames(proto)) {
      const h = proto[name]; const p = Reflect.getMetadata(PATH_METADATA, h); if (p === undefined) continue;
      const m = RequestMethod[Reflect.getMetadata(METHOD_METADATA, h)];
      const t = [h, cls] as never;
      out.push({ ctrl: (w.metatype as { name: string }).name, handler: name, method: m, path: `/${base}/${p}`.replace(/\/+/g, '/').replace(/\/$/, ''),
        public: !!r.getAllAndOverride(IS_PUBLIC, t), platform: r.getAllAndOverride(PLATFORM_PERMISSIONS, t) ?? null, clinic: r.getAllAndOverride(CLINIC_PERMISSIONS, t) ?? null,
        verified: !!r.getAllAndOverride(REQUIRE_VERIFIED_EMAIL, t), stepUp: !!r.getAllAndOverride(REQUIRE_STEP_UP, t) });
    }
  }
  writeFileSync(process.env.OUT!, JSON.stringify(out, null, 1));
  await app.close();
});
