import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { promises as fs } from 'fs';
import nodemailer, { Transporter } from 'nodemailer';
import { homedir } from 'os';
import { join } from 'path';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/**
 * Email provider abstraction. "smtp" delivers through any SMTP provider.
 * "log" (development/test only, rejected in production by env validation) writes each
 * message as JSON to ~/.petcare/mail so developers and E2E tests can read verification links.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private transporter?: Transporter;
  private readonly driver: 'log' | 'smtp';
  private readonly from: string;

  constructor(config: ConfigService) {
    this.driver = config.get('integrations.email.driver') ?? 'log';
    this.from = config.get('integrations.email.from')!;
    if (this.driver === 'smtp') this.transporter = nodemailer.createTransport(config.getOrThrow<string>('integrations.email.smtpUrl'));
  }

  static mailDir() {
    return join(homedir(), '.petcare', process.env.NODE_ENV === 'test' ? 'mail-test' : 'mail');
  }

  async send(msg: EmailMessage): Promise<{ providerRef: string }> {
    if (this.driver === 'smtp') {
      const info = await this.transporter!.sendMail({ from: this.from, ...msg });
      return { providerRef: info.messageId };
    }
    const dir = EmailService.mailDir();
    await fs.mkdir(dir, { recursive: true });
    const ref = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await fs.writeFile(join(dir, `${ref}.json`), JSON.stringify({ from: this.from, ...msg, sentAt: new Date().toISOString() }, null, 2));
    this.logger.log(`[email:log] to=${msg.to} subject="${msg.subject}"`);
    return { providerRef: `log:${ref}` };
  }
}

/** Minimal, accessible HTML email layout. */
/** HTML-escape a value before interpolating it into email markup (names, messages and other user input). */
export const escapeHtml = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** `title` is plain text (escaped here). `bodyHtml` is trusted markup: callers must escape every user value with escapeHtml(). */
export function emailLayout(title: string, bodyHtml: string, action?: { label: string; url: string }): string {
  const href = /^https?:\/\//.test(action?.url ?? '') ? escapeHtml(action!.url) : '#';
  const button = action
    ? `<p style="margin:28px 0"><a href="${href}" style="background:#0f766e;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${escapeHtml(action.label)}</a></p><p style="font-size:12px;color:#64748b">Or open this link: ${href}</p>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#f8faf9;font-family:Inter,Segoe UI,Arial,sans-serif;color:#1f2933">
<div style="max-width:560px;margin:0 auto;padding:32px 24px"><div style="font-weight:700;color:#0f766e;font-size:18px;margin-bottom:24px">PetCare</div>
<div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:28px"><h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(title)}</h1>${bodyHtml}${button}</div>
<p style="font-size:12px;color:#94a3b8;margin-top:24px">You can change notification preferences in PetCare settings.</p></div></body></html>`;
}
