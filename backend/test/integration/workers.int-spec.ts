import { INestApplication, INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Job } from 'bullmq';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { MailerService } from '../../src/infrastructure/email/mailer.service';
import { QueueService } from '../../src/infrastructure/queues/queue.service';
import { QUEUES } from '../../src/infrastructure/queues/queue-names';
import { AppointmentEventHandlers } from '../../src/modules/appointments/appointment-events';
import { BillingEventHandlers } from '../../src/modules/billing/billing-events';
import { LabEventHandlers } from '../../src/modules/laboratory/lab-events';
import { WorkerModule } from '../../src/worker.module';
import { EmailWorker } from '../../src/workers/notification.worker';
import { ReminderDelivery, ReminderDispatcher } from '../../src/workers/reminder.worker';
import { DomainEventsWorker, MaintenanceWorker } from '../../src/workers/scheduler.service';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, registerUser, TestClinic, TestUser, uniqueEmail } from '../utils';

/**
 * Background jobs, exercised through the real worker module. BullMQ consumers are not started:
 * processors are invoked directly, so results are deterministic and independent of timing.
 */
describe('Background workers', () => {
  let app: INestApplication;
  let worker: INestApplicationContext;
  let prisma: PrismaService;
  let clinic: TestClinic;
  let owner: TestUser;
  let petId: string;
  const job = <T>(data: T, extra: Partial<Job> = {}) => ({ data, attemptsMade: 1, opts: { attempts: 6 }, ...extra }) as unknown as Job<T>;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    const ref = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    worker = ref;
    // register domain-event handlers without starting queue consumers
    for (const h of [AppointmentEventHandlers, BillingEventHandlers, LabEventHandlers]) (ref.get(h) as { onModuleInit(): void }).onModuleInit();
    clinic = await createClinic(app);
    owner = await registerUser(app);
    petId = (await createPet(app, owner, 'Worker')).id;
    await prisma.medicalRecordAccess.create({ data: { petId, clinicId: clinic.clinicId, scope: 'BASIC', grantedById: owner.id } });
  });
  afterAll(async () => { await worker.close(); await app.close(); });

  it('relays outbox events exactly once and handlers notify the owner idempotently', async () => {
    const inv = (await request(app.getHttpServer()).post('/api/v1/clinic/invoices').set(clinicHeaders(clinic)).send({ petId, items: [{ type: 'OTHER', description: 'Exam', quantity: 1, unitPrice: 40 }] }).expect(201)).body.data;
    await request(app.getHttpServer()).post(`/api/v1/clinic/invoices/${inv.id}/issue`).set(clinicHeaders(clinic)).expect(200);
    const event = await prisma.outboxEvent.findFirstOrThrow({ where: { type: 'invoice.issued', aggregateId: inv.id } });
    expect(event.processedAt).toBeNull();
    expect(await worker.get(MaintenanceWorker).relayOutbox()).toBeGreaterThanOrEqual(1);
    expect((await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } })).processedAt).not.toBeNull();
    const queued = await worker.get(QueueService).queue(QUEUES.domainEvents).getJob(`evt-${event.id}`);
    expect(queued?.data).toEqual({ eventId: event.id });
    await worker.get(MaintenanceWorker).relayOutbox(); // already processed: not re-enqueued
    const events = worker.get(DomainEventsWorker);
    await events.process(job({ eventId: event.id }));
    await events.process(job({ eventId: event.id })); // redelivery
    const notes = await prisma.notification.findMany({ where: { userId: owner.id, link: `/billing/invoices/${inv.id}` } });
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toContain(inv.number);
  });

  it('dispatches due reminders with id-only payloads, without duplicates, and delivers each once', async () => {
    const appt = await prisma.appointment.create({ data: { reference: `PC-W${Date.now()}`, petId, bookedById: owner.id, clinicId: clinic.clinicId, branchId: clinic.branchId, doctorId: clinic.doctorId, serviceId: clinic.serviceId, startAt: new Date(Date.now() + 2 * 3_600_000), endAt: new Date(Date.now() + 2.5 * 3_600_000), status: 'CONFIRMED' } });
    const r = await prisma.reminder.create({ data: { petId, sourceType: 'APPOINTMENT', sourceId: appt.id, kind: 'appointment.2h', scheduledFor: new Date(Date.now() - 1000), dedupeKey: `test:${appt.id}:2h` } });
    const dispatcher = worker.get(ReminderDispatcher);
    await dispatcher.dispatch();
    await dispatcher.dispatch();
    const q = worker.get(QueueService).queue(QUEUES.appointmentReminders);
    const j = await q.getJob(`reminder-${r.id}`);
    expect(j?.data).toEqual({ reminderId: r.id });
    expect(JSON.stringify(j?.data)).not.toMatch(/@|Worker|token/);
    const delivery = worker.get(ReminderDelivery);
    expect(await delivery.deliver(r.id)).toEqual({ sent: 1 });
    expect(await delivery.deliver(r.id)).toEqual({ skipped: 'SENT' });
    const notes = await prisma.notification.findMany({ where: { userId: owner.id, title: { contains: 'Upcoming appointment' } } });
    expect(notes.length).toBe(1);
    expect(notes[0].link).toBe(`/appointments/${appt.id}`);
  });

  it('re-validates the source before sending: reminders for cancelled appointments are cancelled, not sent', async () => {
    const appt = await prisma.appointment.create({ data: { reference: `PC-X${Date.now()}`, petId, bookedById: owner.id, clinicId: clinic.clinicId, branchId: clinic.branchId, doctorId: clinic.doctorId, serviceId: clinic.serviceId, startAt: new Date(Date.now() + 26 * 3_600_000), endAt: new Date(Date.now() + 26.5 * 3_600_000), status: 'CANCELLED_BY_CLINIC' } });
    const r = await prisma.reminder.create({ data: { petId, sourceType: 'APPOINTMENT', sourceId: appt.id, kind: 'appointment.24h', scheduledFor: new Date(), dedupeKey: `test:${appt.id}:24h` } });
    const res = await worker.get(ReminderDelivery).deliver(r.id);
    expect(res).toHaveProperty('cancelled');
    expect((await prisma.reminder.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('CANCELLED');
    expect(await prisma.notification.count({ where: { dedupeKey: { startsWith: `reminder:${r.id}` } } })).toBe(0);
  });

  it('expires abandoned booking holds and frees the slot', async () => {
    const mk = (offsetH: number, holdExpiresAt: Date) => prisma.appointment.create({ data: { reference: `PC-H${Date.now()}${offsetH}`, petId, bookedById: owner.id, clinicId: clinic.clinicId, branchId: clinic.branchId, doctorId: clinic.doctorId, serviceId: clinic.serviceId, startAt: new Date(Date.now() + offsetH * 3_600_000), endAt: new Date(Date.now() + (offsetH + 0.5) * 3_600_000), status: 'DRAFT', holdExpiresAt } });
    const stale = await mk(30, new Date(Date.now() - 60_000));
    const fresh = await mk(31, new Date(Date.now() + 600_000));
    await worker.get(MaintenanceWorker).process({ name: 'expire-reservations' } as Job);
    expect(await prisma.appointment.count({ where: { id: stale.id } })).toBe(0);
    expect(await prisma.appointment.count({ where: { id: fresh.id } })).toBe(1);
  });

  it('email worker delivers outbox emails by id and wipes bodies when retries are exhausted', async () => {
    const prevInline = process.env.QUEUE_INLINE;
    process.env.QUEUE_INLINE = 'false';
    try {
      const mailer = worker.get(MailerService);
      const ok = await mailer.send({ to: uniqueEmail('wk'), subject: 'Hello', text: 'token=abc', html: '<p>x</p>' });
      const emailWorker = worker.get(EmailWorker);
      await emailWorker.process(job({ emailId: ok }));
      expect(await prisma.outboundEmail.findUniqueOrThrow({ where: { id: ok } })).toMatchObject({ status: 'SENT', payloadEnc: null });
      const bad = await mailer.send({ to: uniqueEmail('wk'), subject: 'Hello', text: 'token=def', html: '<p>y</p>' });
      await emailWorker.onFailed(job({ emailId: bad }, { attemptsMade: 5 }), new Error('timeout'));
      expect((await prisma.outboundEmail.findUniqueOrThrow({ where: { id: bad } })).payloadEnc).not.toBeNull(); // retries remain
      await emailWorker.onFailed(job({ emailId: bad }, { attemptsMade: 6 }), new Error('timeout'));
      expect(await prisma.outboundEmail.findUniqueOrThrow({ where: { id: bad } })).toMatchObject({ status: 'FAILED', payloadEnc: null });
    } finally {
      process.env.QUEUE_INLINE = prevInline;
    }
  });

  it('owner-facing data written by workers stays scoped to the owner', async () => {
    const stranger = await registerUser(app);
    const mine = await request(app.getHttpServer()).get('/api/v1/notifications').set(auth(owner)).expect(200);
    const theirs = await request(app.getHttpServer()).get('/api/v1/notifications').set(auth(stranger)).expect(200);
    expect(mine.body.data.length).toBeGreaterThan(0);
    expect(theirs.body.data.some((n: { link: string }) => mine.body.data.some((m: { link: string }) => m.link === n.link))).toBe(false);
  });
});
