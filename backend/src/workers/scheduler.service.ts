import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { PrismaService } from '../infrastructure/database/prisma.service';
import { QueueService } from '../infrastructure/queues/queue.service';
import { DEFAULT_JOB_OPTIONS, QUEUES, workerConcurrency } from '../infrastructure/queues/queue-names';
import { MailerService } from '../infrastructure/email/mailer.service';
import { StorageService } from '../infrastructure/storage/storage.service';
import { MessageAttachmentsService } from '../modules/messaging/message-attachments.service';
import { QUARANTINE_PREFIX } from '../modules/medical-documents/document-processing.service';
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
const OUTBOX_BATCH = 500;
const OUTBOX_MAX_ROUNDS = 10;
const ROLL_PAGE = 200;

@Processor(QUEUES.maintenance, { concurrency: workerConcurrency(QUEUES.maintenance) })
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
    private readonly storage: StorageService,
    private readonly attachments: MessageAttachmentsService,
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
    await every('purge-upload-quarantine', 6 * 60 * 60_000);
    await every('expire-abandoned-uploads', 60 * 60_000);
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
      // Orphaned uploads (abandoned, or re-sent after processing). Local driver only; S3/R2 use a lifecycle rule on quarantine/.
      case 'purge-upload-quarantine': return this.storage.purgeLocalPrefix(QUARANTINE_PREFIX, 24 * 3600_000);
      case 'expire-abandoned-uploads': return Promise.all([this.expireAbandonedUploads(), this.attachments.expireUnsent()]);
    }
  }

  /**
   * Publishes committed outbox events exactly once per event id (deterministic jobId), then marks them processed.
   * Batched (PERF-04): one addBulk and one UPDATE per batch of OUTBOX_BATCH, looping while batches are full, bounded
   * per run so one run cannot monopolize the worker. A re-published event is ignored by BullMQ (same jobId).
   */
  async relayOutbox() {
    let total = 0;
    for (let round = 0; round < OUTBOX_MAX_ROUNDS; round++) {
      const events = await this.prisma.outboxEvent.findMany({ where: { processedAt: null, attempts: { lt: 10 } }, orderBy: { createdAt: 'asc' }, take: OUTBOX_BATCH, select: { id: true, type: true } });
      if (!events.length) break;
      const ids = events.map((e) => e.id);
      try {
        await this.queues.queue(QUEUES.domainEvents).addBulk(events.map((e) => ({ name: e.type, data: { eventId: e.id }, opts: { ...DEFAULT_JOB_OPTIONS, jobId: `evt-${e.id}` } })));
        await this.prisma.outboxEvent.updateMany({ where: { id: { in: ids }, processedAt: null }, data: { processedAt: new Date() } });
      } catch (err) {
        await this.prisma.outboxEvent.updateMany({ where: { id: { in: ids } }, data: { attempts: { increment: 1 }, lastError: (err as Error).message.slice(0, 1000) } });
        break;
      }
      total += events.length;
      if (events.length < OUTBOX_BATCH) break;
    }
    return total;
  }

  /**
   * Uploads that were started but never completed (connection lost, tab closed) would otherwise sit in a pet's
   * documents as "Processing…" forever. After 24 hours they are marked REJECTED with a reason; the rows are kept
   * (no file data was ever stored for them). Documents that already have an available version are untouched.
   */
  async expireAbandonedUploads(olderThanMs = 24 * 3600_000) {
    const cutoff = new Date(Date.now() - olderThanMs);
    const versions = await this.prisma.documentVersion.updateMany({ where: { uploadStatus: 'PENDING_UPLOAD', createdAt: { lt: cutoff } }, data: { uploadStatus: 'REJECTED', rejectReason: 'Upload was not completed' } });
    const docs = await this.prisma.medicalDocument.updateMany({ where: { status: 'PENDING_UPLOAD', createdAt: { lt: cutoff } }, data: { status: 'REJECTED' } });
    return { versions: versions.count, documents: docs.count };
  }

  async expireReservations() {
    const expired = await this.prisma.appointment.findMany({ where: { status: 'DRAFT', holdExpiresAt: { lt: new Date() } }, select: { id: true }, take: 1_000 });
    if (expired.length) {
      // Abandoned holds have no clinical meaning; deleting them frees the slot (exclusion constraint).
      await this.prisma.appointmentStatusHistory.deleteMany({ where: { appointmentId: { in: expired.map((e) => e.id) } } });
      await this.prisma.appointmentService.deleteMany({ where: { appointmentId: { in: expired.map((e) => e.id) } } });
      await this.prisma.appointment.deleteMany({ where: { id: { in: expired.map((e) => e.id) }, status: 'DRAFT' } });
    }
    return expired.length;
  }

  /** Keyset-paged (PERF-05): memory stays bounded however many schedules exist; each item keeps its own transaction. */
  async rollCareReminders() {
    let count = 0;
    for (let cursor: string | undefined; ;) {
      const page = await this.prisma.medicationSchedule.findMany({ where: { status: 'ACTIVE', item: { prescription: { status: 'ACTIVE' } }, ...(cursor ? { id: { gt: cursor } } : {}) }, select: { id: true }, orderBy: { id: 'asc' }, take: ROLL_PAGE });
      for (const s of page) await this.prisma.$transaction((tx) => this.prescriptions.syncScheduleReminders(tx, s.id));
      count += page.length;
      if (page.length < ROLL_PAGE) break;
      cursor = page[page.length - 1].id;
    }
    for (let cursor: string | undefined; ;) {
      const page = await this.prisma.feedingPlan.findMany({ where: { active: true, remindersEnabled: true, ...(cursor ? { id: { gt: cursor } } : {}) }, select: { id: true }, orderBy: { id: 'asc' }, take: ROLL_PAGE });
      for (const p of page) await this.prisma.$transaction((tx) => this.lifestyle.syncFeedingReminders(tx, p.id));
      count += page.length;
      if (page.length < ROLL_PAGE) break;
      cursor = page[page.length - 1].id;
    }
    return count;
  }

  async completePrescriptions() {
    const today = new Date(new Date().toISOString().slice(0, 10));
    const done = await this.prisma.prescription.findMany({ where: { status: 'ACTIVE', items: { every: { endDate: { lt: today } } } }, select: { id: true, prescribedById: true }, take: 500 });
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

@Processor(QUEUES.domainEvents, { concurrency: workerConcurrency(QUEUES.domainEvents) })
export class DomainEventsWorker extends WorkerHost {
  constructor(private readonly prisma: PrismaService, private readonly handlers: DomainEventHandlers) { super(); }
  async process(job: Job<{ eventId: string }>) {
    const e = await this.prisma.outboxEvent.findUnique({ where: { id: job.data.eventId } });
    if (e) await this.handlers.handle(e);
  }
}

@Injectable()
export class SchedulerMarker {}
