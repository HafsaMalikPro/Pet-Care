import { INestApplication } from '@nestjs/common';
import { createHash } from 'crypto';
import { AddressInfo, createServer, Server } from 'net';
import request from 'supertest';
import { PrismaService } from '../../src/infrastructure/database/prisma.service';
import { auth, createPet, createTestApp, registerUser } from '../utils';

/**
 * External integrations exercised over their REAL wire protocols against LOCAL stand-ins (no credentials needed):
 * - ClamAV: a minimal clamd speaking the INSTREAM protocol (length-prefixed chunks, NUL-terminated reply).
 * - SMTP: a minimal SMTP server (EHLO/MAIL/RCPT/DATA) receiving mail sent by nodemailer.
 * - Google OAuth: the authorization redirect our side builds (PKCE S256, state, exact redirect URI).
 * These prove PetCare's client code; they do NOT prove the real providers (ClamAV signatures, a mail provider,
 * Google) work. Those remain BLOCKED until real credentials and services exist (docs/EXTERNAL_INTEGRATIONS_STATUS.md).
 */
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const listen = (server: Server) => new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));

/** clamd INSTREAM: "zINSTREAM\0", then <uint32 length><bytes>... until a zero length; replies "stream: OK\0" or "...FOUND\0". */
function fakeClamd(mode: { broken?: boolean }) {
  const scanned: number[] = [];
  const server = createServer((sock) => {
    let buf = Buffer.alloc(0);
    let body = Buffer.alloc(0);
    let headerSeen = false;
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!headerSeen) {
        const nul = buf.indexOf(0);
        if (nul < 0) return;
        if (buf.subarray(0, nul).toString() !== 'zINSTREAM') { sock.end('UNKNOWN COMMAND\0'); return; }
        headerSeen = true;
        buf = buf.subarray(nul + 1);
      }
      while (buf.length >= 4) {
        const n = buf.readUInt32BE(0);
        if (n === 0) {
          scanned.push(body.length);
          if (mode.broken) sock.end('INSTREAM size limit exceeded. ERROR\0');
          else sock.end(body.includes(Buffer.from(EICAR)) ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
          return;
        }
        if (buf.length < 4 + n) return;
        body = Buffer.concat([body, buf.subarray(4, 4 + n)]);
        buf = buf.subarray(4 + n);
      }
    });
  });
  return { server, scanned };
}

/** Minimal SMTP receiver: records the envelope and the DATA of each message. */
function fakeSmtp() {
  const messages: { from: string; to: string[]; data: string }[] = [];
  const server = createServer((sock) => {
    let cur = { from: '', to: [] as string[], data: '' };
    let inData = false;
    let pending = '';
    sock.write('220 localhost ESMTP test\r\n');
    sock.on('data', (d) => {
      pending += d.toString();
      if (inData) {
        const end = pending.indexOf('\r\n.\r\n');
        if (end < 0) return;
        cur.data = pending.slice(0, end);
        pending = pending.slice(end + 5);
        messages.push(cur);
        cur = { from: '', to: [], data: '' };
        inData = false;
        sock.write('250 OK queued\r\n');
      }
      let nl: number;
      while (!inData && (nl = pending.indexOf('\r\n')) >= 0) {
        const line = pending.slice(0, nl);
        pending = pending.slice(nl + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO' || cmd === 'HELO') sock.write('250 localhost\r\n');
        else if (cmd === 'MAIL') { cur.from = line; sock.write('250 OK\r\n'); }
        else if (cmd === 'RCPT') { cur.to.push(line); sock.write('250 OK\r\n'); }
        else if (cmd === 'DATA') { inData = true; sock.write('354 End data with <CR><LF>.<CR><LF>\r\n'); }
        else if (cmd === 'QUIT') { sock.end('221 Bye\r\n'); }
        else sock.write('250 OK\r\n');
      }
    });
  });
  return { server, messages };
}

const ENV_KEYS = ['MALWARE_SCANNER', 'CLAMAV_HOST', 'CLAMAV_PORT', 'EMAIL_DRIVER', 'SMTP_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_CALLBACK_URL'];

describe('External integrations over their wire protocols (local stand-ins)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const saved: Record<string, string | undefined> = {};
  const clamd = fakeClamd({});
  const smtp = fakeSmtp();
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    for (const k of ENV_KEYS) saved[k] = process.env[k];
    const [clamPort, smtpPort] = [await listen(clamd.server), await listen(smtp.server)];
    Object.assign(process.env, {
      MALWARE_SCANNER: 'clamav', CLAMAV_HOST: '127.0.0.1', CLAMAV_PORT: String(clamPort),
      EMAIL_DRIVER: 'smtp', SMTP_URL: `smtp://127.0.0.1:${smtpPort}?ignoreTLS=true`,
      GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'test-only-secret', GOOGLE_CALLBACK_URL: 'http://localhost:4000/api/v1/auth/google/callback',
    });
    ({ app, prisma } = await createTestApp());
  });
  afterAll(async () => {
    await app?.close();
    clamd.server.close();
    smtp.server.close();
    for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  });

  async function upload(token: { token: string }, petId: string, bytes: Buffer) {
    const init = await http().post(`/api/v1/pets/${petId}/documents`).set(auth(token)).send({ title: 'Scan me', category: 'OTHER', fileName: 'scan.pdf', mimeType: 'application/pdf', sizeBytes: bytes.length, checksumSha256: createHash('sha256').update(bytes).digest('hex') }).expect(201);
    await http().put(new URL(init.body.data.upload.url).pathname).set('Content-Type', 'application/pdf').send(bytes).expect(200);
    return { id: init.body.data.document.id as string, done: await http().post(`/api/v1/documents/${init.body.data.document.id}/versions/1/complete`).set(auth(token)).send({}) };
  }

  it('ClamAV: streams uploads to clamd; clean files become available, EICAR is rejected', async () => {
    const owner = await registerUser(app);
    const pet = await createPet(app, owner, 'Scanned');
    const clean = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
    const ok = await upload(owner, pet.id, clean);
    expect(ok.done.status).toBe(200);
    const okVersion = await prisma.documentVersion.findFirstOrThrow({ where: { documentId: ok.id } });
    expect(okVersion).toMatchObject({ uploadStatus: 'AVAILABLE', scanStatus: 'CLEAN' });
    expect(clamd.scanned).toContain(clean.length); // the bytes really went through the INSTREAM protocol

    const infected = Buffer.concat([clean, Buffer.from(`\n${EICAR}\n`)]);
    const bad = await upload(owner, pet.id, infected);
    const badDoc = await prisma.medicalDocument.findUniqueOrThrow({ where: { id: bad.id }, include: { versions: true } });
    expect(badDoc.versions[0].uploadStatus).not.toBe('AVAILABLE');
    expect(JSON.stringify(bad.done.body)).toMatch(/Malware detected|REJECTED|rejected/i);
    await http().get(`/api/v1/documents/${bad.id}/download`).set(auth(owner)).expect(404);
  });

  it('SMTP: verification emails are delivered over SMTP with the right envelope and an escaped body', async () => {
    const before = smtp.messages.length;
    const email = `smtp.${Date.now()}@test.petcare.local`;
    await http().post('/api/v1/auth/register').send({ email, password: 'Sup3rSecretPass', firstName: '<b>Eve</b>', lastName: 'Smith', timezone: 'Europe/London', acceptTerms: true }).expect(202);
    await new Promise((r) => setTimeout(r, 300));
    const msg = smtp.messages.slice(before).find((m) => m.to.some((t) => t.includes(email)));
    expect(msg).toBeTruthy();
    expect(msg!.data).toMatch(/Subject: .*[Vv]erif/);
    expect(msg!.data).toContain('verify-email?token=');
    // multipart/alternative: the text/plain part may show the raw name; the text/html part must escape it
    const html = msg!.data.slice(msg!.data.indexOf('Content-Type: text/html'));
    expect(html).toContain('&lt;b&gt;Eve&lt;/b&gt;');
    expect(html).not.toContain('<b>Eve</b>');
  });

  it('Google OAuth: the authorization redirect uses PKCE S256, a state value and the exact callback URL', async () => {
    const providers = await http().get('/api/v1/auth/providers').expect(200);
    expect(providers.body.data.google).toBe(true);
    const r = await http().get('/api/v1/auth/google').query({ next: '/dashboard' }).expect(302);
    const url = new URL(r.headers.location);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe('test-client-id.apps.googleusercontent.com');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:4000/api/v1/auth/google/callback');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get('state')!.length).toBeGreaterThanOrEqual(16);
    expect(String(r.headers['set-cookie'])).toMatch(/pc_oauth=.*HttpOnly/i); // verifier and state kept server-side in an httpOnly cookie
  });
});

describe('ClamAV failure handling (local stand-in returning an error)', () => {
  it('fails closed: a clamd error never marks a file clean', async () => {
    const { MalwareScannerService } = await import('../../src/infrastructure/storage/malware-scanner.service');
    const broken = fakeClamd({ broken: true });
    const port = await listen(broken.server);
    const config = { get: (k: string) => ({ 'storage.malwareScanner': 'clamav', 'storage.clamavHost': '127.0.0.1', 'storage.clamavPort': port } as Record<string, unknown>)[k] };
    const scanner = new MalwareScannerService(config as never);
    expect((await scanner.scan(Buffer.from('hello'))).result).toBe('FAILED');
    broken.server.close();
    const down = new MalwareScannerService({ get: (k: string) => ({ 'storage.malwareScanner': 'clamav', 'storage.clamavHost': '127.0.0.1', 'storage.clamavPort': 1 } as Record<string, unknown>)[k] } as never);
    expect((await down.scan(Buffer.from('hello'))).result).toBe('FAILED');
  });
});
