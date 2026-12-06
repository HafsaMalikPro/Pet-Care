import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PrismaService } from '../infrastructure/database/prisma.service';
import { QueueService } from '../infrastructure/queues/queue.service';
import { QUEUES, QueueName, workerConcurrency } from '../infrastructure/queues/queue-names';
import { NotificationService } from '../modules/notifications/notification.service';
import { buildReminderMessage, REMINDER_QUEUE_FOR } from './reminder-content';

/** Sends one reminder after re-validating its source event. Idempotent: only SCHEDULED reminders send once. */
@Injectable()
export class ReminderDelivery {
  private readonly logger = new Logger('ReminderDelivery');
  constructor(private readonly prisma: PrismaService, private readonly notifications: NotificationService) {}

  async deliver(reminderId: string) {
    const r = await this.prisma.reminder.findUnique({ where: { id: reminderId } });
    if (!r || r.status !== 'SCHEDULED') return { skipped: r?.status ?? 'missing' };
    const msg = await buildReminderMessage(this.prisma, r);
    if (!msg.valid) {
      await this.prisma.reminder.updateMany({ where: { id: r.id, status: 'SCHEDULED' }, data: { status: 'CANCELLED', cancelledAt: new Date(), lastError: msg.reason } });
      return { cancelled: msg.reason };
    }
    const claimed = await this.prisma.reminder.updateMany({ where: { id: r.id, status: 'SCHEDULED' }, data: { status: 'SENT', sentAt: new Date() } });
    if (!claimed.count) return { skipped: 'already processed' };
    await this.notifications.notify({ userIds: msg.userIds!, category: msg.category!, title: msg.title!, body: msg.body!, link: msg.link, dedupeKey: `reminder:${r.id}`, data: { reminderId: r.id, kind: r.kind } });
    return { sent: msg.userIds!.length };
  }
}

/** Polls due reminders and enqueues them on the type-specific queue (jobId = reminder id → no duplicates). */
@Injectable()
export class ReminderDispatcher {
  private readonly logger = new Logger('ReminderDispatcher');
  constructor(private readonly prisma: PrismaService, private readonly queues: QueueService) {}

  async dispatch(windowMinutes = 15) {
    const until = new Date(Date.now() + windowMinutes * 60_000);
    const due = await this.prisma.reminder.findMany({ where: { status: 'SCHEDULED', scheduledFor: { lte: until } }, orderBy: { scheduledFor: 'asc' }, take: 1000, select: { id: true, sourceType: true, scheduledFor: true } });
    for (const r of due) {
      const stale = r.scheduledFor.getTime() < Date.now() - 6 * 3_600_000;
      if (stale) {
        // Never deliver a reminder hours late (e.g. after an outage); mark it failed for visibility.
        await this.prisma.reminder.updateMany({ where: { id: r.id, status: 'SCHEDULED' }, data: { status: 'FAILED', lastError: 'Missed delivery window' } });
        continue;
      }
      await this.queues.add(REMINDER_QUEUE_FOR[r.sourceType] as QueueName, 'deliver', { reminderId: r.id }, { jobId: `reminder-${r.id}`, delay: Math.max(0, r.scheduledFor.getTime() - Date.now()) });
    }
    return due.length;
  }
}

abstract class ReminderProcessorBase extends WorkerHost {
  constructor(protected readonly delivery: ReminderDelivery) { super(); }
  process(job: Job<{ reminderId: string }>) {
    return this.delivery.deliver(job.data.reminderId);
  }
}
@Processor(QUEUES.appointmentReminders, { concurrency: workerConcurrency(QUEUES.appointmentReminders) }) export class AppointmentReminderWorker extends ReminderProcessorBase { constructor(d: ReminderDelivery) { super(d); } }
@Processor(QUEUES.vaccinationReminders, { concurrency: workerConcurrency(QUEUES.vaccinationReminders) }) export class VaccinationReminderWorker extends ReminderProcessorBase { constructor(d: ReminderDelivery) { super(d); } }
@Processor(QUEUES.medicationReminders, { concurrency: workerConcurrency(QUEUES.medicationReminders) }) export class MedicationReminderWorker extends ReminderProcessorBase { constructor(d: ReminderDelivery) { super(d); } }
@Processor(QUEUES.followUpReminders, { concurrency: workerConcurrency(QUEUES.followUpReminders) }) export class FollowUpReminderWorker extends ReminderProcessorBase { constructor(d: ReminderDelivery) { super(d); } }
@Processor(QUEUES.careReminders, { concurrency: workerConcurrency(QUEUES.careReminders) }) export class CareReminderWorker extends ReminderProcessorBase { constructor(d: ReminderDelivery) { super(d); } }
