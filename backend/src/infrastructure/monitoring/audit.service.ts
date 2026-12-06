import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { RequestMeta } from '../../common/decorators';
import { PrismaService, Tx } from '../database/prisma.service';

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  clinicId?: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: unknown;
  meta?: RequestMeta;
}

const SENSITIVE = /password|token|secret|hash|card|cvv/i;
/**
 * Audit snapshots as plain JSON, with secrets redacted. Values are first serialized the way API responses are
 * (Date → ISO string, Prisma Decimal → string, BigInt → string, undefined and functions dropped). Walking class
 * instances directly would turn every Date into {} and make Decimal values unwritable to the JSON column.
 */
export function auditJson(v: unknown): unknown {
  if (v === undefined) return undefined;
  const plain: unknown = JSON.parse(JSON.stringify(v, (_k, val: unknown) => (typeof val === 'bigint' ? val.toString() : val)) ?? 'null');
  const scrub = (x: unknown): unknown => {
    if (x === null || typeof x !== 'object') return x;
    if (Array.isArray(x)) return x.map(scrub);
    return Object.fromEntries(Object.entries(x as Record<string, unknown>).map(([k, val]) => [k, SENSITIVE.test(k) ? '[redacted]' : scrub(val)]));
  };
  return scrub(plain);
}

/** Append-only audit trail for sensitive and clinical actions (never logs secrets). */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry, tx?: Tx) {
    const db = tx ?? this.prisma;
    try {
      await db.auditLog.create({
        data: {
          actorId: entry.actorId ?? null,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId ?? null,
          clinicId: entry.clinicId ?? null,
          before: (auditJson(entry.before) ?? undefined) as Prisma.InputJsonValue | undefined,
          after: (auditJson(entry.after) ?? undefined) as Prisma.InputJsonValue | undefined,
          metadata: (auditJson(entry.metadata) ?? undefined) as Prisma.InputJsonValue | undefined,
          ipAddress: entry.meta?.ip,
          userAgent: entry.meta?.userAgent?.slice(0, 500),
          requestId: entry.meta?.requestId,
        },
      });
    } catch (e) {
      if (tx) throw e;
      this.logger.error(`Audit write failed for ${entry.action}: ${(e as Error).message}`);
    }
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
