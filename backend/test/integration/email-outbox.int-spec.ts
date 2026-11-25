import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { decryptData } from '../../src/common/utils/data-crypto';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { EmailService } from '../../src/infrastructure/email/email.service';
import { MailerService } from '../../src/infrastructure/email/mailer.service';
import { QueueService } from '../../src/infrastructure/queues/queue.service';
import { QUEUES } from '../../src/infrastructure/queues/queue-names';
import { createTestApp, lastEmailTo, uniqueEmail } from '../utils';

/** S-1: verification/reset links must never be stored in Redis job payloads. */
describe('Transactional email outbox (no secrets in Redis)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let mailer: MailerService;
  let queues: QueueService;
  const inline = process.env.QUEUE_INLINE;
  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    mailer = app.get(MailerService);
    queues = app.get(QueueService);
  });
  afterEach(() => { process.env.QUEUE_INLINE = inline; jest.restoreAllMocks(); });
  afterAll(() => app.close());

  it('queues only an email id; Redis job data contains no link, token or address', async () => {
    process.env.QUEUE_INLINE = 'false';
    const email = uniqueEmail('outbox');
    await request(app.getHttpServer()).post('/api/v1/auth/forgot-password').send({ email: 'nobody@example.com' }).expect(200);
    // a real account so a reset link is generated
    await request(app.getHttpServer()).post('/api/v1/auth/register').send({ email, password: 'Copper-Lantern-Fig7', firstName: 'Out', lastName: 'Box', acceptTerms: true }).expect(202);
    await request(app.getHttpServer()).post('/api/v1/auth/forgot-password').send({ email }).expect(200);
    const rows = await prisma.outboundEmail.findMany({ where: { status: 'QUEUED' }, orderBy: { createdAt: 'desc' }, take: 5 });
    expect(rows.length).toBeGreaterThanOrEqual(2); // verification + reset for this user
    for (const row of rows.slice(0, 2)) {
      const job = await queues.queue(QUEUES.email).getJob(`email-${row.id}`);
      expect(job).toBeTruthy();
      expect(job!.data).toEqual({ emailId: row.id });
      const raw = JSON.stringify(job!.data) + JSON.stringify(job!.opts);
      expect(raw).not.toMatch(/token=|https?:\/\/|@|reset|verify/i);
      // encrypted at rest in the database too
      expect(row.payloadEnc).toMatch(/^v2\./); // current ciphertext format (HKDF-derived key, SEC-15)
      expect(row.payloadEnc).not.toContain(email);
      expect(row.payloadEnc).not.toMatch(/token=/);
    }
    const reset = rows.map((r) => JSON.parse(decryptData('email-outbox', r.payloadEnc!)) as { to: string; subject: string; text: string }).find((m) => m.to === email && /reset/i.test(m.subject));
    expect(reset?.text).toMatch(/token=/); // the link exists only inside the encrypted row
  });

  it('delivers from the encrypted row, then wipes the body; delivery is idempotent', async () => {
    process.env.QUEUE_INLINE = 'false';
    const to = uniqueEmail('deliver');
    const id = await mailer.send({ to, subject: 'Reset your password', text: 'https://app.example/reset?token=abc123', html: '<p>x</p>' });
    expect(await lastEmailTo(to)).toBeNull();
    expect(await mailer.deliver(id)).toEqual({ sent: true });
    expect((await lastEmailTo(to))?.text).toContain('token=abc123');
    const row = await prisma.outboundEmail.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'SENT', payloadEnc: null, attempts: 1 });
    expect(await mailer.deliver(id)).toEqual({ skipped: true }); // retries after success never resend
  });

  it('keeps the encrypted body for retries, wipes it on permanent failure', async () => {
    process.env.QUEUE_INLINE = 'false';
    const id = await mailer.send({ to: uniqueEmail('fail'), subject: 'Verify', text: 'token=zzz', html: '<p>z</p>' });
    jest.spyOn(app.get(EmailService), 'send').mockRejectedValue(new Error('SMTP 421 try later'));
    await expect(mailer.deliver(id)).rejects.toThrow('SMTP 421');
    let row = await prisma.outboundEmail.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'QUEUED', attempts: 1, lastError: 'SMTP 421 try later' });
    expect(row.payloadEnc).toBeTruthy();
    await mailer.markFailed(id, 'SMTP 421 try later');
    row = await prisma.outboundEmail.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'FAILED', payloadEnc: null });
  });

  it('rejects tampered ciphertext', () => {
    expect(() => decryptData('email-outbox', 'v1.AAAA.BBBB.CCCC')).toThrow();
    expect(() => decryptData('other-purpose', 'v1.x.y.z')).toThrow();
  });
});
