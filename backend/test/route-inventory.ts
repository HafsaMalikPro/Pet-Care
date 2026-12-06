import { INestApplication, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { CLINIC_PERMISSIONS, IS_PUBLIC, PLATFORM_PERMISSIONS, REQUIRE_STEP_UP, REQUIRE_VERIFIED_EMAIL } from '../src/common/decorators';

/** One HTTP route with the authorization metadata the global AuthGuard enforces (read from the live Nest app). */
export interface RouteInfo {
  controller: string;
  handler: string;
  method: string;
  /** Path without the /api/v1 prefix, e.g. /pets/:petId */
  path: string;
  public: boolean;
  platform: string[] | null;
  clinic: string[] | null;
  verifiedEmail: boolean;
  stepUp: boolean;
  /** Class of the @Body() parameter, if any (used to synthesize valid bodies). */
  bodyType?: object;
}

export const routeKey = (r: { method: string; path: string }) => `${r.method} ${r.path}`;

/** Every route registered in the application, sorted by path then method. */
export function collectRoutes(app: INestApplication): RouteInfo[] {
  const discovery = app.get(DiscoveryService);
  const reflector = app.get(Reflector);
  const scanner = app.get(MetadataScanner);
  const out: RouteInfo[] = [];
  for (const wrapper of discovery.getControllers()) {
    if (!wrapper.instance || !wrapper.metatype) continue;
    const proto = Object.getPrototypeOf(wrapper.instance) as Record<string, unknown>;
    const cls = wrapper.metatype as unknown as object;
    const base = (Reflect.getMetadata(PATH_METADATA, cls) as string | undefined) ?? '';
    for (const name of scanner.getAllMethodNames(proto)) {
      const handler = proto[name] as object;
      const sub = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
      if (sub === undefined) continue;
      const targets = [handler, cls] as never;
      out.push({
        controller: (wrapper.metatype as { name: string }).name,
        handler: name,
        method: RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number],
        path: `/${base}/${sub}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1'),
        public: !!reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets),
        platform: reflector.getAllAndOverride<string[]>(PLATFORM_PERMISSIONS, targets) ?? null,
        clinic: reflector.getAllAndOverride<string[]>(CLINIC_PERMISSIONS, targets) ?? null,
        verifiedEmail: !!reflector.getAllAndOverride<boolean>(REQUIRE_VERIFIED_EMAIL, targets),
        stepUp: !!reflector.getAllAndOverride<boolean>(REQUIRE_STEP_UP, targets),
        bodyType: bodyTypeOf(cls, proto, name),
      });
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

function bodyTypeOf(cls: object, proto: object, name: string): object | undefined {
  const args = (Reflect.getMetadata(ROUTE_ARGS_METADATA, cls, name) ?? {}) as Record<string, { index: number }>;
  const key = Object.keys(args).find((k) => k.split(':')[0] === String(RouteParamtypes.BODY));
  if (!key) return undefined;
  const types = (Reflect.getMetadata('design:paramtypes', proto, name) ?? []) as object[];
  const t = types[args[key].index];
  return t && t !== Object ? t : undefined;
}
