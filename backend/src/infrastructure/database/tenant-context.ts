import { Injectable } from '@nestjs/common';
import { PrismaService, Tx } from './prisma.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs clinic-scoped queries with PostgreSQL row-level security engaged.
 *
 * The tenant is set with set_config(..., is_local => true) inside an interactive transaction, so it is
 * scoped to that transaction and is reset before the pooled connection is reused: it cannot leak to
 * another request. Use the provided `tx` client for every query inside `fn`; queries made through the
 * root PrismaService run on other connections without the tenant set.
 *
 * This is a second line of defense: services still filter by clinicId explicitly.
 */
@Injectable()
export class TenantContext {
  constructor(private readonly prisma: PrismaService) {}

  run<T>(clinicId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    if (!UUID.test(clinicId)) throw new Error('TenantContext requires a clinic UUID');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.clinic_id', ${clinicId}, true)`;
      return fn(tx);
    }, { timeout: 15_000, maxWait: 5_000 });
  }
}
