import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { NotificationService } from '../../src/modules/notifications/notification.service';
import { WorkerModule } from '../../src/worker.module';
import { DeliveryService } from '../../src/workers/notification.worker';
import { pushAckToken } from '../../src/common/utils/push-ack';
import { auth, clinicHeaders, createClinic, createPet, createTestApp, registerUser, TestUser } from '../utils';

/** Preferences are honoured at send time; a failed channel never makes a notification disappear. */
describe('Notification delivery and preferences', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let worker: TestingModule;
  let notifier: NotificationService;
  const http = () => request(app.getHttpServer());
  const prefs = (u: TestUser, preferences: { category: string; inApp: boolean; email: boolean; push: boolean; sms: boolean }[]) => http().put('/api/v1/notification-preferences').set(auth(u)).send({ preferences }).expect(200);
  const listed = async (u: TestUser) => ((await http().get('/api/v1/notifications').set(auth(u)).expect(200)).body.data as { title: string }[]).map((n) => n.title);
  const unread = async (u: TestUser) => (await http().get('/api/v1/notifications/unread-count').set(auth(u)).expect(200)).body.data.unread as number;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    notifier = app.get(NotificationService);
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
  });
  afterAll(async () => {
    await worker?.close();
    await app?.close();
  });

  it('creates nothing when every channel is off for the category', async () => {
    const u = await registerUser(app);
    await prefs(u, [{ category: 'MEDICATION', inApp: false, email: false, push: false, sms: false }]);
    const out = await notifier.notify({ userIds: [u.id], category: 'MEDICATION', title: 'Dose due', body: 'x', dedupeKey: `t:${Date.now()}` });
    expect(out).toHaveLength(0);
    expect(await prisma.notification.count({ where: { userId: u.id } })).toBe(0);
  });

  it('in-app off: not listed or counted; it appears in-app only if the other channel fails', async () => {
    const u = await registerUser(app);
    await prefs(u, [{ category: 'APPOINTMENT', inApp: false, email: true, push: false, sms: false }]);
    const [n] = await notifier.notify({ userIds: [u.id], category: 'APPOINTMENT', title: 'Visit tomorrow', body: 'x', dedupeKey: `t:${Date.now()}` });
    expect(n.deliveries.map((d) => d.channel)).toEqual(['EMAIL']);
    expect(await listed(u)).not.toContain('Visit tomorrow');
    expect(await unread(u)).toBe(0);
    await worker.get(DeliveryService).fail(n.deliveries[0].id, 'SMTP 550 mailbox unavailable');
    expect(await listed(u)).toContain('Visit tomorrow');
    expect(await unread(u)).toBe(1);
  });

  it('push requested but unavailable: the delivery is recorded as skipped and the notification stays visible in-app', async () => {
    const u = await registerUser(app);
    await prefs(u, [{ category: 'LABORATORY', inApp: false, email: false, push: true, sms: false }]);
    await prisma.pushSubscription.create({ data: { userId: u.id, endpoint: `https://fcm.googleapis.com/fcm/send/${Date.now()}`, p256dh: 'x', auth: 'y' } });
    const [n] = await notifier.notify({ userIds: [u.id], category: 'LABORATORY', title: 'Results ready', body: 'x', dedupeKey: `t:${Date.now()}` });
    const push = n.deliveries.find((d) => d.channel === 'PUSH')!;
    await worker.get(DeliveryService).deliver(push.id); // VAPID keys are not configured in tests: push is unavailable
    const d = await prisma.notificationDelivery.findUniqueOrThrow({ where: { id: push.id } });
    expect(d.status).toBe('SKIPPED');
    expect(await listed(u)).toContain('Results ready');
  });

  it('never notifies the same user twice for the same event', async () => {
    const u = await registerUser(app);
    const key = `dup:${Date.now()}`;
    const results = await Promise.all([0, 1, 2].map(() => notifier.notify({ userIds: [u.id, u.id], category: 'SYSTEM', title: 'Once', body: 'x', dedupeKey: key })));
    expect(results.flat()).toHaveLength(1);
    expect(await prisma.notification.count({ where: { userId: u.id, title: 'Once' } })).toBe(1);
  });

  describe('push: accepted by the push service is not delivered', () => {
    const pushNotification = async (u: TestUser, data?: Record<string, unknown>) => {
      await prefs(u, [{ category: 'SYSTEM', inApp: true, email: false, push: true, sms: false }]);
      await prisma.pushSubscription.create({ data: { userId: u.id, endpoint: `https://fcm.googleapis.com/fcm/send/${Date.now()}${Math.random()}`, p256dh: 'x', auth: 'y' } });
      const [n] = await notifier.notify({ userIds: [u.id], category: 'SYSTEM', title: 'Ack test', body: 'x', dedupeKey: `ack:${Date.now()}:${Math.random()}`, data });
      const push = n.deliveries.find((d) => d.channel === 'PUSH')!;
      // What the worker records when the push service answers 201 (live sending is covered by test/live/push.live-spec.ts)
      await prisma.notificationDelivery.update({ where: { id: push.id }, data: { status: 'ACCEPTED', sentAt: new Date() } });
      return push.id;
    };
    const ack = (deliveryId: string, token: string) => http().post('/api/v1/push/ack').send({ deliveryId, token });
    const status = async (id: string) => (await prisma.notificationDelivery.findUniqueOrThrow({ where: { id } })).status;

    it('only a device acknowledgement with the right token marks it delivered; wrong tokens change nothing', async () => {
      const u = await registerUser(app);
      const id = await pushNotification(u);
      expect(await status(id)).toBe('ACCEPTED');
      await ack(id, 'not-the-token').expect(202);
      await ack(id, pushAckToken(crypto.randomUUID())).expect(202); // a token for another delivery
      expect(await status(id)).toBe('ACCEPTED');
      await ack(id, pushAckToken(id)).expect(202);
      const d = await prisma.notificationDelivery.findUniqueOrThrow({ where: { id } });
      expect(d.status).toBe('DELIVERED');
      expect(d.deliveredAt).not.toBeNull();
      const first = d.deliveredAt!.getTime();
      await ack(id, pushAckToken(id)).expect(202); // repeated acknowledgements are harmless
      expect((await prisma.notificationDelivery.findUniqueOrThrow({ where: { id } })).deliveredAt!.getTime()).toBe(first);
      const listed = (await http().get('/api/v1/notifications').set(auth(u)).expect(200)).body.data[0];
      expect(listed.deliveries).toEqual([expect.objectContaining({ channel: 'PUSH', status: 'DELIVERED' })]);
    });

    it('acknowledgements cannot touch non-push or failed deliveries, and malformed input is refused', async () => {
      const u = await registerUser(app);
      await prefs(u, [{ category: 'SYSTEM', inApp: true, email: true, push: false, sms: false }]);
      const [n] = await notifier.notify({ userIds: [u.id], category: 'SYSTEM', title: 'Email only', body: 'x', dedupeKey: `ackmail:${Date.now()}` });
      const email = n.deliveries.find((d) => d.channel === 'EMAIL')!;
      await ack(email.id, pushAckToken(email.id)).expect(202);
      expect(await status(email.id)).toBe('QUEUED');
      await http().post('/api/v1/push/ack').send({ deliveryId: 'not-a-uuid', token: 'x' }).expect(422);
    });

    it('a clinic message counts as Delivered when the owner’s device acknowledges the push, not when the push service accepts it', async () => {
      const clinic = await createClinic(app);
      const owner = await registerUser(app);
      const pet = await createPet(app, owner, 'Acked');
      await prisma.medicalRecordAccess.create({ data: { petId: pet.id, clinicId: clinic.clinicId, scope: 'BASIC', grantedById: owner.id } });
      const conv = (await http().post('/api/v1/conversations').set(auth(owner)).send({ clinicId: clinic.clinicId, petId: pet.id, subject: 'Ack', body: 'Hello' }).expect(201)).body.data;
      await prefs(owner, [{ category: 'SYSTEM', inApp: true, email: false, push: true, sms: false }]);
      await prisma.pushSubscription.create({ data: { userId: owner.id, endpoint: `https://fcm.googleapis.com/fcm/send/m${Date.now()}`, p256dh: 'x', auth: 'y' } });
      const text = `Your results ${Date.now()}`;
      await http().post(`/api/v1/clinic/conversations/${conv.id}/messages`).set(clinicHeaders(clinic)).send({ body: text }).expect(201);
      const clinicStatus = async () => ((await http().get(`/api/v1/clinic/conversations/${conv.id}`).set(clinicHeaders(clinic)).expect(200)).body.data.messages as { body: string; status: string }[]).find((m) => m.body === text)!.status;
      const msg = await prisma.message.findFirstOrThrow({ where: { conversationId: conv.id, body: text } });
      const push = await prisma.notificationDelivery.findFirstOrThrow({ where: { channel: 'PUSH', notification: { dedupeKey: `message:${msg.id}:${owner.id}` } } });
      await prisma.notificationDelivery.update({ where: { id: push.id }, data: { status: 'ACCEPTED', sentAt: new Date() } });
      expect(await clinicStatus()).toBe('SENT'); // accepted by the push service only
      await ack(push.id, pushAckToken(push.id)).expect(202);
      expect(await clinicStatus()).toBe('DELIVERED');
    });
  });
});
