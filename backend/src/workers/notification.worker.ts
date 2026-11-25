import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { PrismaService } from '../infrastructure/database/prisma.service';
import { emailLayout, EmailService } from '../infrastructure/email/email.service';
import { PushService } from '../infrastructure/email/push.service';
import { SmsService } from '../infrastructure/email/sms.service';
import { QUEUES } from '../infrastructure/queues/queue-names';
import { MailerService } from '../infrastructure/email/mailer.service';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Delivers one queued notification channel. Status, attempts and failures are recorded per delivery. */
@Injectable()
export class DeliveryService {
  private readonly logger = new Logger('Delivery');
  constructor(private readonly prisma: PrismaService, private readonly email: EmailService, private readonly sms: SmsService, private readonly push: PushService) {}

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
    let providerRef: string | undefined;
    if (d.channel === 'EMAIL') {
      const url = n.link ? `${appUrl}${n.link}` : appUrl;
      providerRef = (await this.email.send({ to: n.user.email, subject: n.title, text: `${n.body}\n\n${url}`, html: emailLayout(n.title, `<p>${esc(n.body)}</p>`, { label: 'Open PetCare', url }) })).providerRef;
    } else if (d.channel === 'SMS') {
      if (!this.sms.enabled || !n.user.profile?.phone) {
        await this.prisma.notificationDelivery.update({ where: { id: d.id }, data: { status: 'SKIPPED', lastError: 'SMS unavailable' } });
        return;
      }
      providerRef = (await this.sms.send(n.user.profile.phone, `PetCare: ${n.title}. ${n.body}`.slice(0, 320))).providerRef;
    } else if (d.channel === 'PUSH') {
      if (!this.push.enabled || !n.user.pushSubscriptions.length) {
        await this.prisma.notificationDelivery.update({ where: { id: d.id }, data: { status: 'SKIPPED', lastError: 'Push unavailable' } });
        return;
      }
      for (const s of n.user.pushSubscriptions) {
        try {
          await this.push.send(s, { title: n.title, body: n.body, url: n.link ?? '/' });
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await this.prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
          else throw e;
        }
      }
    }
    await this.prisma.notificationDelivery.update({ where: { id: d.id }, data: { status: 'SENT', sentAt: new Date(), providerRef, lastError: null } });
  }

  async fail(deliveryId: string, error: string) {
    await this.prisma.notificationDelivery.updateMany({ where: { id: deliveryId, status: { not: 'SENT' } }, data: { status: 'FAILED', lastError: error.slice(0, 1000) } });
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
@Processor(QUEUES.email) export class EmailWorker extends ChannelWorker { constructor(s: DeliveryService, e: EmailService, m: MailerService) { super(s, e, m); } }
@Processor(QUEUES.sms) export class SmsWorker extends ChannelWorker { constructor(s: DeliveryService, e: EmailService, m: MailerService) { super(s, e, m); } }
