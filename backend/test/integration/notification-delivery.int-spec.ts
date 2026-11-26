import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { NotificationService } from '../../src/modules/notifications/notification.service';
import { WorkerModule } from '../../src/worker.module';
import { DeliveryService } from '../../src/workers/notification.worker';
import { auth, createTestApp, registerUser, TestUser } from '../utils';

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
});
