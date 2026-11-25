import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { PrismaService } from '../infrastructure/database/prisma.service';
import { QueueService } from '../infrastructure/queues/queue.service';
import { QUEUES } from '../infrastructure/queues/queue-names';
import { MailerService } from '../infrastructure/email/mailer.service';
import { AssistantService } from '../modules/assistant/assistant.service';
import { SubscriptionsService } from '../modules/subscriptions/subscriptions.service';
import { LifestyleService } from '../modules/lifestyle/lifestyle.service';
import { PrescriptionsService } from '../modules/prescriptions/prescriptions.service';
import { DomainEventHandlers } from './domain-events';
import { ReminderDispatcher } from './reminder.worker';

/**
 * Repeatable maintenance jobs:
 * - outbox relay (transactional outbox → domain-events queue)
 * - reminder dispatch (due reminders → type-specific queues)
 * - rolling medication / feeding reminder horizon
 * - expiry of abandoned temporary appointment reservations
 * - completion of finished prescriptions
 * - deletion of AI conversations past their retention date
 */
@Processor(QUEUES.maintenance)
export class MaintenanceWorker extends WorkerHost implements OnApplicationBootstrap {
  private readonly logger = new Logger(MaintenanceWorker.name);
  constructor(
    @InjectQueue(QUEUES.maintenance) private readonly queue: Queue,
    private readonly prisma: PrismaService,
    private readonly queues: QueueService,
    private readonly dispatcher: ReminderDispatcher,
    private readonly prescriptions: PrescriptionsService,
    private readonly lifestyle: LifestyleService,
    private readonly handlers: DomainEventHandlers,
    private readonly subscriptions: SubscriptionsService,
    private readonly assistant: AssistantService,
    private readonly mailer: MailerService,
  ) { super(); }

  async onApplicationBootstrap() {
    const every = (name: string, ms: number) => this.queue.upsertJobScheduler(name, { every: ms }, { name, opts: { removeOnComplete: 100, removeOnFail: 500 } });
    await every('outbox-relay', 2_000);
    await every('reminder-dispatch', 30_000);
    await every('expire-reservations', 60_000);
    await every('roll-care-reminders', 30 * 60_000);
    await every('complete-prescriptions', 60 * 60_000);
    await every('expire-subscriptions', 60 * 60_000);
    await every('purge-ai-conversations', 60 * 60_000);
    await every('purge-email-outbox', 6 * 60 * 60_000);
  }

  async process(job: Job) {
    switch (job.name) {
      case 'outbox-relay': return this.relayOutbox();
      case 'reminder-dispatch': return this.dispatcher.dispatch();
      case 'expire-reservations': return this.expireReservations();
      case 'roll-care-reminders': return this.rollCareReminders();
      case 'complete-prescriptions': return this.completePrescriptions();
      case 'expire-subscriptions': return this.subscriptions.expire();
      case 'purge-ai-conversations': return this.assistant.purgeExpired();
      case 'purge-email-outbox': return this.mailer.purge();
    }
  }

  /** Publishes committed outbox events exactly once per event id (jobId), then marks them processed. */
  async relayOutbox() {
    const events = await this.prisma.outboxEvent.findMany({ where: { processedAt: null, attempts: { lt: 10 } }, orderBy: { createdAt: 'asc' }, take: 200 });
    for (const e of events) {
      try {
        await this.queues.add(QUEUES.domainEvents, e.type, { eventId: e.id }, { jobId: `evt-${e.id}` });
        await this.prisma.outboxEvent.update({ where: { id: e.id }, data: { processedAt: new Date() } });
      } catch (err) {
        await this.prisma.outboxEvent.update({ where: { id: e.id }, data: { attempts: { increment: 1 }, lastError: (err as Error).message } });
      }
    }
    return events.length;
  }

  async expireReservations() {
    const expired = await this.prisma.appointment.findMany({ where: { status: 'DRAFT', holdExpiresAt: { lt: new Date() } }, select: { id: true } });
    if (expired.length) {
      // Abandoned holds have no clinical meaning; deleting them frees the slot (exclusion constraint).
      await this.prisma.appointmentStatusHistory.deleteMany({ where: { appointmentId: { in: expired.map((e) => e.id) } } });
      await this.prisma.appointmentService.deleteMany({ where: { appointmentId: { in: expired.map((e) => e.id) } } });
      await this.prisma.appointment.deleteMany({ where: { id: { in: expired.map((e) => e.id) }, status: 'DRAFT' } });
    }
    return expired.length;
  }

  async rollCareReminders() {
    const schedules = await this.prisma.medicationSchedule.findMany({ where: { status: 'ACTIVE', item: { prescription: { status: 'ACTIVE' } } }, select: { id: true } });
    for (const s of schedules) await this.prisma.$transaction((tx) => this.prescriptions.syncScheduleReminders(tx, s.id));
    const plans = await this.prisma.feedingPlan.findMany({ where: { active: true, remindersEnabled: true }, select: { id: true } });
    for (const p of plans) await this.prisma.$transaction((tx) => this.lifestyle.syncFeedingReminders(tx, p.id));
    return schedules.length + plans.length;
  }

  async completePrescriptions() {
    const today = new Date(new Date().toISOString().slice(0, 10));
    const done = await this.prisma.prescription.findMany({ where: { status: 'ACTIVE', items: { every: { endDate: { lt: today } } } }, select: { id: true, prescribedById: true } });
    for (const rx of done) {
      await this.prisma.$transaction(async (tx) => {
        await tx.prescription.update({ where: { id: rx.id }, data: { status: 'COMPLETED' } });
        await tx.medicationSchedule.updateMany({ where: { item: { prescriptionId: rx.id }, status: 'ACTIVE' }, data: { status: 'COMPLETED' } });
        await tx.medicationChange.create({ data: { prescriptionId: rx.id, changeType: 'COMPLETED', changedById: rx.prescribedById, reason: 'Course finished' } });
      });
    }
    return done.length;
  }
}

@Processor(QUEUES.domainEvents)
export class DomainEventsWorker extends WorkerHost {
  constructor(private readonly prisma: PrismaService, private readonly handlers: DomainEventHandlers) { super(); }
  async process(job: Job<{ eventId: string }>) {
    const e = await this.prisma.outboxEvent.findUnique({ where: { id: job.data.eventId } });
    if (e) await this.handlers.handle(e);
  }
}

@Injectable()
export class SchedulerMarker {}
