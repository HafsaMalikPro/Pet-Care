import { createHash, createCipheriv, randomBytes } from 'crypto';
import { decryptData, encryptData, needsReencryption } from '../../src/common/utils/data-crypto';
import { interpretClamdReply } from '../../src/infrastructure/storage/malware-scanner.service';
import { rateLimitThrottlers, rateLimitTracker } from '../../src/common/guards/rate-limit';
import { runtimeDatabaseUrl } from '../../src/infrastructure/database/prisma.service';
import { validateEnv } from '../../src/config/env.validation';
import { DEFAULT_JOB_OPTIONS, FAILED_JOB_RETENTION, workerConcurrency } from '../../src/infrastructure/queues/queue-names';
import { matchTotp, totp } from '../../src/modules/auth/totp';
import { finalKeyFor, isFinalKey } from '../../src/modules/medical-documents/document-processing.service';
import { decodeCursor, encodeCursor } from '../../src/common/pagination/pagination';
import { originAllowed } from '../../src/modules/notifications/realtime.gateway';
import type { Request } from 'express';

const KEYS = ['DATA_ENCRYPTION_KEY', 'DATA_ENCRYPTION_KEY_PREVIOUS', 'MFA_ENCRYPTION_KEY', 'JWT_ACCESS_SECRET', 'NODE_ENV'] as const;
const saved: Record<string, string | undefined> = {};
beforeEach(() => { for (const k of KEYS) saved[k] = process.env[k]; for (const k of KEYS) if (k !== 'NODE_ENV') delete process.env[k]; });
afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

describe('SEC-15 data encryption format and key rotation', () => {
  it('writes v2 (HKDF) ciphertexts and still reads legacy v1 ones', () => {
    process.env.DATA_ENCRYPTION_KEY = 'k'.repeat(40);
    const v2 = encryptData('email-outbox', 'hello');
    expect(v2.startsWith('v2.')).toBe(true);
    expect(decryptData('email-outbox', v2)).toBe('hello');
    // a v1 blob produced exactly as the previous implementation did
    const key = createHash('sha256').update(`petcare:email-outbox:${'k'.repeat(40)}`).digest();
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from('email-outbox'));
    const enc = Buffer.concat([c.update('legacy', 'utf8'), c.final()]);
    const v1 = ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), enc.toString('base64url')].join('.');
    expect(decryptData('email-outbox', v1)).toBe('legacy');
    expect(needsReencryption('email-outbox', v1)).toBe(true);
    expect(needsReencryption('email-outbox', v2)).toBe(false);
  });

  it('decrypts with the previous key during rotation and flags those ciphertexts for re-encryption', () => {
    process.env.DATA_ENCRYPTION_KEY = 'old-'.repeat(10);
    const old = encryptData('mfa-secret', 'secret');
    process.env.DATA_ENCRYPTION_KEY = 'new-'.repeat(10);
    expect(() => decryptData('mfa-secret', old)).toThrow();
    process.env.DATA_ENCRYPTION_KEY_PREVIOUS = 'old-'.repeat(10);
    expect(decryptData('mfa-secret', old)).toBe('secret');
    expect(needsReencryption('mfa-secret', old)).toBe(true);
  });

  it('never falls back to the JWT secret in production', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_ACCESS_SECRET = 'j'.repeat(40);
    expect(() => encryptData('email-outbox', 'x')).toThrow('No encryption key material configured');
  });
});

describe('SEC-20 ClamAV replies fail closed', () => {
  it.each([
    ['stream: OK', 'CLEAN'],
    ['stream: Eicar-Test-Signature FOUND', 'INFECTED'],
    ['INSTREAM size limit exceeded. ERROR', 'FAILED'],
    ['', 'FAILED'],
    ['UNKNOWN COMMAND', 'FAILED'],
  ])('%p → %s', (reply, expected) => expect(interpretClamdReply(reply).result).toBe(expected));
});

describe('SEC-12 rate-limit keys', () => {
  it('counts authenticated traffic per user and anonymous traffic per IP, with a separate per-IP ceiling', () => {
    expect(rateLimitTracker({ user: { id: 'u1' }, ip: '1.2.3.4' } as unknown as Request)).toBe('u:u1');
    expect(rateLimitTracker({ ip: '1.2.3.4' } as unknown as Request)).toBe('ip:1.2.3.4');
    const [perUser, perIp] = rateLimitThrottlers();
    expect(perUser.name).toBe('default');
    expect(perIp.name).toBe('ip');
    expect(perIp.getTracker!({ user: { id: 'u1' }, ip: '5.6.7.8' } as never, undefined as never)).toBe('ip:5.6.7.8');
  });
});

describe('PERF-02 runtime database URL', () => {
  it('adds pool size, pool timeout, statement and idle-transaction timeouts', () => {
    const u = runtimeDatabaseUrl('postgresql://app@db:5432/petcare?schema=public', {} as NodeJS.ProcessEnv)!;
    expect(u).toContain('connection_limit=10');
    expect(u).toContain('pool_timeout=10');
    expect(decodeURIComponent(u)).toContain('-c statement_timeout=30000 -c idle_in_transaction_session_timeout=60000');
  });
  it('never overrides values already in the URL and honours the environment', () => {
    const u = runtimeDatabaseUrl('postgresql://app@db/p?connection_limit=3&options=x', { DATABASE_POOL_SIZE: '25' } as NodeJS.ProcessEnv)!;
    expect(u).toContain('connection_limit=3');
    expect(u).not.toContain('connection_limit=25');
    expect(u.match(/options=/g)).toHaveLength(1);
  });
});

describe('SEC-15/SEC-19 production configuration', () => {
  const base = { NODE_ENV: 'production', DATABASE_URL: 'x', REDIS_URL: 'x', JWT_ACCESS_SECRET: 'p'.repeat(40), STORAGE_SIGNING_SECRET: 's'.repeat(40), EMAIL_DRIVER: 'smtp', SMTP_URL: 'smtps://user:pass@smtp.example.com', STORAGE_DRIVER: 's3', S3_BUCKET: 'petcare-prod', CORS_ORIGINS: 'https://app.example.com', APP_URL: 'https://app.example.com', API_URL: 'https://api.example.com', COOKIE_DOMAIN: '.example.com', MFA_ENCRYPTION_KEY: 'm'.repeat(40) };
  it('requires TRUST_PROXY to be set explicitly', () => {
    expect(() => validateEnv({ ...base })).toThrow(/TRUST_PROXY/);
    expect(() => validateEnv({ ...base, TRUST_PROXY: '1' })).not.toThrow();
  });
  it('requires the SMTP URL and the storage bucket', () => {
    expect(() => validateEnv({ ...base, TRUST_PROXY: '1', SMTP_URL: '' })).toThrow(/SMTP_URL/);
    expect(() => validateEnv({ ...base, TRUST_PROXY: '1', S3_BUCKET: undefined })).toThrow(/S3_BUCKET/);
  });
  it('requires https APP_URL and API_URL', () => {
    expect(() => validateEnv({ ...base, TRUST_PROXY: '1', APP_URL: undefined })).toThrow(/APP_URL/);
    expect(() => validateEnv({ ...base, TRUST_PROXY: '1', APP_URL: 'http://localhost:3000' })).toThrow(/APP_URL/);
    expect(() => validateEnv({ ...base, TRUST_PROXY: '1', API_URL: 'http://api.example.com' })).toThrow(/API_URL/);
  });
  it('requires a COOKIE_DOMAIN shared by the web origins and the API host', () => {
    expect(() => validateEnv({ ...base, TRUST_PROXY: '1', COOKIE_DOMAIN: undefined })).toThrow(/COOKIE_DOMAIN/);
    // A Vercel preview origin cannot share cookies with api.example.com
    expect(() => validateEnv({ ...base, TRUST_PROXY: '1', CORS_ORIGINS: 'https://app.example.com,https://petcare.vercel.app' })).toThrow(/petcare\.vercel\.app/);
    expect(() => validateEnv({ ...base, TRUST_PROXY: '1', API_URL: 'https://petcare-api.onrender.com' })).toThrow(/onrender/);
    // Suffix tricks do not count as the same domain
    expect(() => validateEnv({ ...base, TRUST_PROXY: '1', APP_URL: 'https://app.notexample.com', CORS_ORIGINS: 'https://app.notexample.com' })).toThrow(/does not cover/);
    expect(() => validateEnv({ ...base, TRUST_PROXY: '1', COOKIE_DOMAIN: 'example.com' })).not.toThrow();
  });
  it('rejects a short DATA_ENCRYPTION_KEY', () => {
    expect(() => validateEnv({ ...base, TRUST_PROXY: '1', DATA_ENCRYPTION_KEY: 'short' })).toThrow(/DATA_ENCRYPTION_KEY/);
  });
});

describe('SEC-10/PERF-09 queues', () => {
  it('keeps failed jobs for inspection but bounded', () => {
    expect(DEFAULT_JOB_OPTIONS.removeOnFail).toEqual(FAILED_JOB_RETENTION);
    expect(FAILED_JOB_RETENTION.count).toBeGreaterThan(0);
    expect(FAILED_JOB_RETENTION.age).toBeGreaterThan(0);
  });
  it('sets per-queue concurrency, overridable within bounds', () => {
    expect(workerConcurrency('document-processing')).toBe(2);
    process.env.WORKER_CONCURRENCY_EMAIL = '9';
    expect(workerConcurrency('email')).toBe(9);
    process.env.WORKER_CONCURRENCY_EMAIL = '5000';
    expect(workerConcurrency('email')).toBe(5);
    delete process.env.WORKER_CONCURRENCY_EMAIL;
  });
});

describe('SEC-05 TOTP matching', () => {
  it('returns the matched time step so a used step can be refused', () => {
    const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
    const now = 1_800_000_000_000;
    expect(matchTotp(secret, totp(secret, now), 1, now)).toBe(Math.floor(now / 30_000));
    expect(matchTotp(secret, totp(secret, now + 30_000), 1, now)).toBe(Math.floor(now / 30_000) + 1);
    expect(matchTotp(secret, totp(secret, now + 120_000), 1, now)).toBeNull();
    expect(matchTotp(secret, '12345', 1, now)).toBeNull();
  });
});

describe('SEC-01 storage keys', () => {
  it('derives immutable final keys outside quarantine', () => {
    const k = finalKeyFor('quarantine/pet-1/doc-1/v1-abc.png', 1, 'image/png');
    expect(k).toMatch(/^documents\/pet-1\/doc-1\/final-v1-[0-9a-f-]{36}\.png$/);
    expect(isFinalKey(k)).toBe(true);
    expect(isFinalKey('quarantine/pet-1/doc-1/v1-abc.png')).toBe(false);
  });
});

describe('PERF-03 cursors', () => {
  it('round-trips and rejects tampered cursors', () => {
    const at = new Date('2026-11-25T10:00:00.000Z');
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(decodeCursor(encodeCursor(at, id))).toEqual({ at, id });
    expect(() => decodeCursor(Buffer.from('2026-11-25T10:00:00Z|1 OR 1=1').toString('base64url'))).toThrow();
    expect(() => decodeCursor('%%%')).toThrow();
  });
});

describe('SEC-11 socket origins', () => {
  it('allows the configured app origins and clients without an Origin header only', () => {
    const prev = process.env.CORS_ORIGINS;
    process.env.CORS_ORIGINS = 'https://app.example.com';
    try {
      expect(originAllowed('https://app.example.com')).toBe(true);
      expect(originAllowed('https://evil.example')).toBe(false);
      expect(originAllowed('https://api.example.com')).toBe(false);
      expect(originAllowed(undefined)).toBe(true);
    } finally {
      if (prev === undefined) delete process.env.CORS_ORIGINS; else process.env.CORS_ORIGINS = prev;
    }
  });
});
