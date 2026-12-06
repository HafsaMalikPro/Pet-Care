import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { tenantScope } from './tenant-scope';
import { assertRuntimeRole } from './runtime-role';

export type Tx = Prisma.TransactionClient;

/**
 * Runtime connection settings (PERF-02), added to DATABASE_URL unless the URL already sets them:
 * - connection_limit (DATABASE_POOL_SIZE, default 10 per process) and pool_timeout (DATABASE_POOL_TIMEOUT_SECONDS,
 *   default 10). Size the total, (API instances + worker instances) × pool size, below PostgreSQL max_connections
 *   minus headroom for migrations and admin sessions (see docs/INFRASTRUCTURE.md).
 * - statement_timeout (DATABASE_STATEMENT_TIMEOUT_MS, default 30 s) so one runaway query cannot hold a connection,
 *   and idle_in_transaction_session_timeout (DATABASE_IDLE_TX_TIMEOUT_MS, default 60 s) so a stuck transaction
 *   releases its locks.
 * Only the API and worker use this; migrations and the seed connect with the plain DATABASE_URL.
 */
export function runtimeDatabaseUrl(raw: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (!raw) return raw;
  const has = (k: string) => new RegExp(`[?&]${k}=`).test(raw);
  const add: string[] = [];
  if (!has('connection_limit')) add.push(`connection_limit=${Number(env.DATABASE_POOL_SIZE ?? 10)}`);
  if (!has('pool_timeout')) add.push(`pool_timeout=${Number(env.DATABASE_POOL_TIMEOUT_SECONDS ?? 10)}`);
  if (!has('options')) {
    const statement = Number(env.DATABASE_STATEMENT_TIMEOUT_MS ?? 30_000);
    const idle = Number(env.DATABASE_IDLE_TX_TIMEOUT_MS ?? 60_000);
    add.push(`options=${encodeURIComponent(`-c statement_timeout=${statement} -c idle_in_transaction_session_timeout=${idle}`)}`);
  }
  if (!add.length) return raw;
  return `${raw}${raw.includes('?') ? '&' : '?'}${add.join('&')}`;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly slowLogger = new Logger('SlowQuery');

  constructor() {
    const slowMs = Number(process.env.SLOW_QUERY_MS ?? 500);
    const verbose = process.env.PRISMA_LOG === 'query';
    super({
      datasources: { db: { url: runtimeDatabaseUrl(process.env.DATABASE_URL) } },
      log: [
        ...(verbose || slowMs > 0 ? [{ emit: 'event' as const, level: 'query' as const }] : []),
        { emit: 'stdout' as const, level: 'warn' as const },
        { emit: 'stdout' as const, level: 'error' as const },
      ],
    });
    // Slow-query log (PERF-02): the SQL shape and duration only. Parameter values are never logged (they can hold
    // personal or medical data).
    (this as unknown as { $on(event: 'query', cb: (e: Prisma.QueryEvent) => void): void }).$on('query', (e) => {
      if (verbose) this.slowLogger.debug(`${e.duration} ms ${e.query}`);
      else if (slowMs > 0 && e.duration >= slowMs) this.slowLogger.warn({ durationMs: e.duration, query: e.query.slice(0, 1000) }, `Slow query (${e.duration} ms)`);
    });
    // RLS stage 2: every query of a clinic-scoped request carries the tenant (see tenant-scope.ts). Nest receives the
    // extended client; class members (lifecycle hooks) resolve through it to this instance.
    return withTenantScope(this) as unknown as this;
  }
  async onModuleInit() {
    await this.$connect();
    await assertRuntimeRole(this);
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

type Batch = Prisma.PrismaPromise<unknown>[];
const setTenant = (client: PrismaClient | Tx, clinicId: string) => client.$executeRaw`SELECT set_config('app.clinic_id', ${clinicId}, true)`;

/** Applies the request's tenant (if any) to every query and transaction. Outside a clinic request nothing changes. */
export function withTenantScope(base: PrismaClient) {
  const baseTransaction = base.$transaction.bind(base) as (arg: unknown, opts?: unknown) => Promise<unknown>;
  // Set while a batch built here executes, so its members are not wrapped a second time.
  const batching = new WeakSet<object>();
  return base.$extends({
    query: {
      async $allOperations({ args, query }) {
        const store = tenantScope.getStore();
        if (!store || batching.has(store)) return query(args);
        const [, result] = (await baseTransaction([setTenant(base, store.clinicId), query(args)])) as [unknown, unknown];
        return result;
      },
    },
    client: {
      $transaction(arg: unknown, opts?: unknown) {
        const store = tenantScope.getStore();
        if (!store) return baseTransaction(arg, opts);
        if (typeof arg === 'function') {
          const fn = arg as (tx: Tx) => Promise<unknown>;
          return baseTransaction(async (tx: Tx) => {
            await setTenant(tx, store.clinicId);
            return fn(tx);
          }, opts);
        }
        const inner = { ...store };
        batching.add(inner);
        return tenantScope.run(inner, async () => ((await baseTransaction([setTenant(base, store.clinicId), ...(arg as Batch)], opts)) as unknown[]).slice(1));
      },
    } as unknown as Record<string, unknown>,
  });
}
