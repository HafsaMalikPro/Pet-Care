import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma, ReminderSource } from '@prisma/client';
import type { Tx } from '../../infrastructure/database/prisma.service';

export interface DesiredReminder {
  kind: string;
  scheduledFor: Date;
  petId?: string | null;
  payload?: Record<string, unknown>;
}

/**
 * Event-derived reminders (Part 28). Each reminder references its source entity and the
 * source version it was computed from. sync() recomputes the reminder set for one source inside the
 * same transaction as the business change: obsolete reminders are cancelled, new ones scheduled,
 * duplicates impossible (deterministic dedupeKey). The worker re-validates the source at send time.
 */
@Injectable()
export class ReminderService {
  key(source: ReminderSource, sourceId: string, version: number, r: DesiredReminder) {
    return `${source}:${sourceId}:v${version}:${r.kind}:${r.scheduledFor.toISOString()}`;
  }

  async sync(tx: Tx, source: ReminderSource, sourceId: string, version: number, desired: DesiredReminder[], opts: { horizon?: Date } = {}) {
    const now = new Date();
    const future = desired.filter((d) => d.scheduledFor > now && (!opts.horizon || d.scheduledFor <= opts.horizon));
    const keys = future.map((d) => this.key(source, sourceId, version, d));
    const cancelled = await tx.reminder.updateMany({
      where: { sourceType: source, sourceId, status: 'SCHEDULED', dedupeKey: { notIn: keys.length ? keys : ['∅'] } },
      data: { status: 'CANCELLED', cancelledAt: now },
    });
    if (future.length) {
      await tx.reminder.createMany({
        data: future.map((d, i) => ({
          sourceType: source, sourceId, sourceVersion: version, kind: d.kind, scheduledFor: d.scheduledFor, petId: d.petId ?? null,
          dedupeKey: keys[i], payload: (d.payload ?? {}) as Prisma.InputJsonValue,
        })),
        skipDuplicates: true,
      });
    }
    return { cancelled: cancelled.count, desired: future.length };
  }

  cancelAll(tx: Tx, source: ReminderSource, sourceId: string) {
    return tx.reminder.updateMany({ where: { sourceType: source, sourceId, status: 'SCHEDULED' }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
  }
}

@Global()
@Module({ providers: [ReminderService], exports: [ReminderService] })
export class RemindersModule {}
