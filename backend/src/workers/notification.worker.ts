import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS } from '../infrastructure/redis/redis.module';
import type { Job } from 'bullmq';
import { pushAckToken } from '../common/utils/push-ack';
import { PrismaService } from '../infrastructure/database/prisma.service';
import { emailLayout, EmailService } from '../infrastructure/email/email.service';
import { PushService } from '../infrastructure/email/push.service';
import { isAllowedPushEndpoint } from '../common/utils/push-endpoint';
import { SmsService } from '../infrastructure/email/sms.service';
import { QUEUES, workerConcurrency } from '../infrastructure/queues/queue-names';
import { MailerService } from '../infrastructure/email/mailer.service';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Delivers one queued notification channel. Status, attempts and failures are recorded per delivery. */
@Injectable()
export class DeliveryService {
  private readonly logger = new Logger('Delivery');
  constructor(private readonly prisma: PrismaService, private readonly email: EmailService, private readonly sms: SmsService, private readonly push: PushService, @Inject(REDIS) private readonly redis: Redis) {}

  async deliver(deliveryId: string) {
    const d = await this.prisma.notificationDelivery.findUnique({ where: { id: deliveryId }, include: { notification: { include: { user: { select: { email: true, status: true, profile: { select: { phone: true } }, pushSubscriptions: true } } } } } });
    if (!d || d.status === 'SENT' || d.status === 'SKIPPED') return;
    const n = d.notification;
    if (n.user.status !== 'ACTIVE') {
      await this.prisma.notificationDelivery.update({ where: { id: d.id }, data: { status: 'SKIPPED', lastError: 'User inactive' } });
      return;
    }
    await this.prisma.notificationDelivery.update({ where: { id: d.id }, data: { attempts: { increment: 1 } } });
    const appUrl = process.env.APP_URL ?? 'http://localhost:3000';
    const apiUrl = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
    let providerRef: string | undefined;
    if (d.channel === 'EMAIL') {
      const url = n.link ? `${appUrl}${n.link}` : appUrl;
      providerRef = (await this.email.send({ to: n.user.email, subject: n.title, text: `${n.body}\n\n${url}`, html: emailLayout(n.title, `<p>${esc(n.body)}</p>`, { label: 'Open PetCare', url }) })).providerRef;
    } else if (d.channel === 'SMS') {
      if (!this.sms.enabled || !n.user.profile?.phone) {
        await this.prisma.notificationDelivery.update({ where: { id: d.id }, data: { status: 'SKIPPED', lastError: 'SMS unavailable' } });
        await this.fallbackToInApp(n.id);
        return;
      }
      providerRef = (await this.sms.send(n.user.profile.phone, `PetCare: ${n.title}. ${n.body}`.slice(0, 320))).providerRef;
    } else if (d.channel === 'PUSH') {
      if (!this.push.enabled || !n.user.pushSubscriptions.length) {
        await this.prisma.notificationDelivery.update({ where: { id: d.id }, data: { status: 'SKIPPED', lastError: 'Push unavailable' } });
        await this.fallbackToInApp(n.id);
        return;
      }
      // Devices already reached in an earlier attempt are skipped on retry (PERF-10: no duplicate pushes).
      const sentKey = `push-sent:${d.id}`;
      const alreadySent = new Set(await this.redis.smembers(sentKey).catch(() => [] as string[]));
      let reached = alreadySent.size;
      for (const s of n.user.pushSubscriptions) {
        if (alreadySent.has(s.id)) continue;
        // Rows stored before endpoint validation may point anywhere (SSRF): drop them instead of sending.
        if (!isAllowedPushEndpoint(s.endpoint)) {
          await this.prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
          continue;
        }
        try {
          // The ack descriptor lets the service worker confirm display; acceptance by the push service is not delivery.
          await this.push.send(s, { title: n.title, body: n.body, url: n.link ?? '/', ack: { url: `${apiUrl}/api/v1/push/ack`, deliveryId: d.id, token: pushAckToken(d.id) } });
          reached++;
          await this.redis.multi().sadd(sentKey, s.id).expire(sentKey, 86_400).exec().catch(() => undefined);
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await this.prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
          else throw e;
        }
      }
      if (!reached) {
        // Every device's subscription had expired: nothing was delivered, so say so and keep it in-app.
        await this.prisma.notificationDelivery.update({ where: { id: d.id }, data: { status: 'SKIPPED', lastError: 'No reachable device' } });
        await this.fallbackToInApp(n.id);
        return;
      }
    }
    // Push: ACCEPTED by the push service (DELIVERED only after the device acknowledges). Email/SMS: SENT to the provider.
    await this.prisma.notificationDelivery.update({ where: { id: d.id }, data: { status: d.channel === 'PUSH' ? 'ACCEPTED' : 'SENT', sentAt: new Date(), providerRef, lastError: null } });
  }

  /** A channel could not deliver: make sure the notification is at least in the in-app list (never lost). */
  private async fallbackToInApp(notificationId: string) {
    await this.prisma.notification.updateMany({ where: { id: notificationId, inAppVisible: false }, data: { inAppVisible: true } });
  }

  async fail(deliveryId: string, error: string) {
    await this.prisma.notificationDelivery.updateMany({ where: { id: deliveryId, status: { not: 'SENT' } }, data: { status: 'FAILED', lastError: error.slice(0, 1000) } });
    const d = await this.prisma.notificationDelivery.findUnique({ where: { id: deliveryId }, select: { notificationId: true } });
    if (d) await this.fallbackToInApp(d.notificationId);
    this.logger.error(`Delivery ${deliveryId} permanently failed: ${error}`);
  }
}

abstract class ChannelWorker extends WorkerHost {
  protected readonly logger = new Logger(this.constructor.name);
  constructor(protected readonly svc: DeliveryService, protected readonly email: EmailService, protected readonly mailer: MailerService) { super(); }
  async process(job: Job<{ deliveryId?: string; emailId?: string }>) {
    if (job.data.deliveryId) return this.svc.deliver(job.data.deliveryId);
    // transactional email: the job only references the encrypted outbox row (no secrets in Redis)
    if (job.data.emailId) return this.mailer.deliver(job.data.emailId);
  }
  @OnWorkerEvent('failed')
  async onFailed(job: Job<{ deliveryId?: string; emailId?: string }>, err: Error) {
    const final = job.attemptsMade >= (job.opts.attempts ?? 1);
    if (final && job.data.deliveryId) await this.svc.fail(job.data.deliveryId, err.message);
    else if (final && job.data.emailId) await this.mailer.markFailed(job.data.emailId, err.message);
    else this.logger.warn(`Job ${job.id} attempt ${job.attemptsMade} failed: ${err.message}`);
  }
}
@Processor(QUEUES.email, { concurrency: workerConcurrency(QUEUES.email) }) export class EmailWorker extends ChannelWorker { constructor(s: DeliveryService, e: EmailService, m: MailerService) { super(s, e, m); } }
@Processor(QUEUES.sms, { concurrency: workerConcurrency(QUEUES.sms) }) export class SmsWorker extends ChannelWorker { constructor(s: DeliveryService, e: EmailService, m: MailerService) { super(s, e, m); } }
