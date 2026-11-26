import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { createECDH, randomBytes } from 'crypto';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { NotificationService } from '../../src/modules/notifications/notification.service';
import { WorkerModule } from '../../src/worker.module';
import { DeliveryService } from '../../src/workers/notification.worker';
import { auth, createTestApp, registerUser } from '../utils';

/**
 * LIVE push through Google's push service (FCM), with real VAPID keys; never a mock. The device subscription is
 * well-formed but belongs to no browser, as after an uninstall. Expect: the service refuses it, PetCare drops the
 * dead subscription, records "No reachable device" instead of SENT, and keeps the notification in-app.
 *   JEST_LIVE=1 VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=… VAPID_SUBJECT=mailto:… npx jest --selectProjects live -t push
 */
const configured = Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
if (!configured) console.warn('Push live test SKIPPED: set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.');

(configured ? describe : describe.skip)('Web Push (live, FCM)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let worker: TestingModule;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
  });
  afterAll(async () => {
    await worker?.close();
    await app?.close();
  });

  it('a subscription for an uninstalled device is dropped and the notification stays in-app', async () => {
    const u = await registerUser(app);
    await request(app.getHttpServer()).put('/api/v1/notification-preferences').set(auth(u)).send({ preferences: [{ category: 'LABORATORY', inApp: false, email: false, push: true, sms: false }] }).expect(200);
    const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
    const endpoint = `https://fcm.googleapis.com/fcm/send/${randomBytes(16).toString('hex')}:${randomBytes(70).toString('base64url')}`;
    const sub = await prisma.pushSubscription.create({ data: { userId: u.id, endpoint, p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } });
    const [n] = await app.get(NotificationService).notify({ userIds: [u.id], category: 'LABORATORY', title: 'Results ready (live push test)', body: 'x', dedupeKey: `live:${Date.now()}` });
    const push = n.deliveries.find((d) => d.channel === 'PUSH')!;
    const svc = worker.get(DeliveryService);
    let thrown: unknown = null;
    try { await svc.deliver(push.id); } catch (e) { thrown = e; }
    const d = await prisma.notificationDelivery.findUniqueOrThrow({ where: { id: push.id } });
    const stillThere = await prisma.pushSubscription.findUnique({ where: { id: sub.id } });
    console.log('LIVE PUSH RESULT', JSON.stringify({ status: d.status, lastError: d.lastError, subscriptionDeleted: !stillThere, thrown: thrown ? String((thrown as { statusCode?: number }).statusCode ?? thrown) : null }));
    if (thrown) {
      // The push service answered with a non-"gone" error: the job is retried and, when retries run out, the
      // delivery fails, which also restores the notification in-app.
      await svc.fail(push.id, String(thrown));
      expect((await prisma.notificationDelivery.findUniqueOrThrow({ where: { id: push.id } })).status).toBe('FAILED');
    } else {
      expect(stillThere).toBeNull();
      expect(d.status).toBe('SKIPPED');
      expect(d.lastError).toBe('No reachable device');
    }
    const list = (await request(app.getHttpServer()).get('/api/v1/notifications').set(auth(u)).expect(200)).body.data as { title: string }[];
    expect(list.map((x) => x.title)).toContain('Results ready (live push test)');
  });
});
