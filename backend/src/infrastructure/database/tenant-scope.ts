import { AsyncLocalStorage } from 'async_hooks';

/**
 * Request-scoped tenant for PostgreSQL row-level security (RLS stage 2, docs/RLS.md).
 *
 * `TenantScopeInterceptor` runs every clinic-scoped request (one whose guard resolved a ClinicContext) inside
 * `tenantScope.run({ clinicId })`. PrismaService then applies `set_config('app.clinic_id', clinicId, true)` to every
 * query of that request:
 *  - a single query runs as a two-statement batch transaction [set_config, query] on one pooled connection;
 *  - an interactive `$transaction(fn)` sets the tenant once as its first statement (`tx` queries inherit it);
 *  - a batch `$transaction([...])` gets set_config prepended.
 * `is_local => true` scopes the setting to that transaction, so it is cleared at COMMIT/ROLLBACK and can never leak
 * to another request through the pool.
 *
 * Prisma queries are lazy: the tenant is resolved when a query is awaited (executed), not when it is built. Request
 * code always awaits inside the request's async context, so this is the request's tenant.
 */
export interface TenantStore {
  clinicId: string;
}

export const tenantScope = new AsyncLocalStorage<TenantStore>();

export const currentTenant = (): string | undefined => tenantScope.getStore()?.clinicId;

/**
 * Runs `fn` with no tenant (RLS policies then allow every row, as for owner, platform and worker paths). Only for
 * work inside a clinic request that is authorized in the application and intentionally reads other tenants.
 */
export function withoutTenant<T>(fn: () => T): T {
  return tenantScope.exit(fn);
}
