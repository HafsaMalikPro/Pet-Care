import { decryptData, encryptData } from '../../src/common/utils/data-crypto';

const KEY_VARS = ['DATA_ENCRYPTION_KEY', 'MFA_ENCRYPTION_KEY', 'JWT_ACCESS_SECRET'] as const;

describe('data-crypto (AES-256-GCM, purpose-bound)', () => {
  // Unit tests do not load .env: provide key material explicitly so the result never depends on the caller's shell.
  const saved: Partial<Record<(typeof KEY_VARS)[number], string>> = {};
  beforeEach(() => {
    for (const k of KEY_VARS) { saved[k] = process.env[k]; delete process.env[k]; }
    process.env.DATA_ENCRYPTION_KEY = 'unit-test-data-encryption-key-0123456789abcdef';
  });
  afterEach(() => {
    for (const k of KEY_VARS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  });

  it('round-trips and uses a fresh IV each time', () => {
    const a = encryptData('email-outbox', 'secret link');
    const b = encryptData('email-outbox', 'secret link');
    expect(a).not.toBe(b);
    expect(decryptData('email-outbox', a)).toBe('secret link');
  });
  it('cannot be decrypted for another purpose or after tampering', () => {
    const c = encryptData('email-outbox', 'x');
    expect(() => decryptData('mfa', c)).toThrow();
    const parts = c.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => decryptData('email-outbox', parts.join('.'))).toThrow();
  });
  it('cannot be decrypted with different key material', () => {
    const c = encryptData('email-outbox', 'x');
    process.env.DATA_ENCRYPTION_KEY = 'a-different-key-0123456789abcdef-0123456789';
    expect(() => decryptData('email-outbox', c)).toThrow();
  });
  it('refuses to encrypt without any key material', () => {
    delete process.env.DATA_ENCRYPTION_KEY;
    expect(() => encryptData('email-outbox', 'x')).toThrow('No encryption key material configured');
  });
});
