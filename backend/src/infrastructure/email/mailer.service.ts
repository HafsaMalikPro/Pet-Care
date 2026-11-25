import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { decryptData, encryptData } from '../../common/utils/data-crypto';
import { PrismaService } from '../database/prisma.service';
import { QueueService } from '../queues/queue.service';
import { QUEUES } from '../queues/queue-names';
import { EmailMessage, EmailService } from './email.service';

const PURPOSE = 'email-outbox';

/**
 * Transactional email entry point (verification, password reset, invitations, transfers).
 * Messages are stored encrypted in `outbound_emails`; the queue job carries only the row id, so Redis
 * never holds links, tokens or message bodies. The stored body is wiped after delivery or permanent failure.
 */
@Injectable()
export class MailerService {
  private readonly logger = new Logger(MailerService.name);
  constructor(private readonly queues: QueueService, private readonly email: EmailService, private readonly prisma: PrismaService) {}

  async send(msg: EmailMessage) {
    const row = await this.prisma.outboundEmail.create({ data: { payloadEnc: encryptData(PURPOSE, JSON.stringify(msg)) }, select: { id: true } });
    if (process.env.QUEUE_INLINE === 'true') {
      await this.deliver(row.id, true);
      return row.id;
    }
    await this.queues.add(QUEUES.email, 'transactional', { emailId: row.id }, { jobId: `email-${row.id}` });
    return row.id;
  }

  /** Worker entry point. Idempotent: an already-sent email is not sent again. */
  async deliver(emailId: string, finalAttempt = false) {
    const row = await this.prisma.outboundEmail.findUnique({ where: { id: emailId } });
    if (!row || row.status === 'SENT' || !row.payloadEnc) return { skipped: true };
    try {
      await this.email.send(JSON.parse(decryptData(PURPOSE, row.payloadEnc)) as EmailMessage);
      await this.prisma.outboundEmail.update({ where: { id: emailId }, data: { status: 'SENT', sentAt: new Date(), payloadEnc: null, attempts: { increment: 1 }, lastError: null } });
      return { sent: true };
    } catch (e) {
      const error = (e as Error).message.slice(0, 500);
      await this.prisma.outboundEmail.update({ where: { id: emailId }, data: { attempts: { increment: 1 }, lastError: error, ...(finalAttempt ? { status: 'FAILED', payloadEnc: null } : {}) } });
      if (finalAttempt) this.logger.error(`Email ${emailId} permanently failed: ${error}`);
      throw e;
    }
  }

  /** Called when the queue gives up: mark failed and wipe the encrypted body (links are single-use; users can resend). */
  async markFailed(emailId: string, error: string) {
    await this.prisma.outboundEmail.updateMany({ where: { id: emailId, status: { not: 'SENT' } }, data: { status: 'FAILED', payloadEnc: null, lastError: error.slice(0, 500) } });
  }

  /** Retention: drop delivery metadata after 30 days. */
  async purge() {
    const r = await this.prisma.outboundEmail.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } });
    return r.count;
  }
}

@Global()
@Module({ providers: [MailerService], exports: [MailerService] })
export class MailerModule {}
