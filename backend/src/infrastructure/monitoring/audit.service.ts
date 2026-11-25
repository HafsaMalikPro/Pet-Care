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
function scrub(v: unknown): unknown {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(scrub);
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, val]) => [k, SENSITIVE.test(k) ? '[redacted]' : scrub(val)]));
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
          before: (scrub(entry.before) ?? undefined) as Prisma.InputJsonValue | undefined,
          after: (scrub(entry.after) ?? undefined) as Prisma.InputJsonValue | undefined,
          metadata: (scrub(entry.metadata) ?? undefined) as Prisma.InputJsonValue | undefined,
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
