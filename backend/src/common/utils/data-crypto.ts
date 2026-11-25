import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'crypto';

/**
 * AES-256-GCM for application-level encryption of sensitive data at rest (queued email bodies, MFA secrets).
 *
 * Format v2 (current): `v2.<iv>.<tag>.<ciphertext>`; the key is derived with HKDF-SHA256 from the key material, with
 * the purpose as HKDF info and as AES-GCM additional data, so keys for different purposes are independent (SEC-15).
 * Format v1 (legacy, read-only): key = SHA-256("petcare:<purpose>:<material>").
 *
 * Key material: DATA_ENCRYPTION_KEY, falling back to MFA_ENCRYPTION_KEY. Outside production only, it may fall back to
 * JWT_ACCESS_SECRET so development works without extra setup; production refuses to start without a dedicated key
 * (config/env.validation.ts). Rotation: set the new value in DATA_ENCRYPTION_KEY and the old one in
 * DATA_ENCRYPTION_KEY_PREVIOUS; decryption tries both, encryption uses only the new key.
 */
function currentMaterial(): string {
  const m = process.env.DATA_ENCRYPTION_KEY || process.env.MFA_ENCRYPTION_KEY || (process.env.NODE_ENV === 'production' ? '' : process.env.JWT_ACCESS_SECRET) || '';
  if (!m) throw new Error('No encryption key material configured');
  return m;
}

function materials(): string[] {
  const prev = process.env.DATA_ENCRYPTION_KEY_PREVIOUS;
  return prev ? [currentMaterial(), prev] : [currentMaterial()];
}

function v2Key(material: string, purpose: string): Buffer {
  return Buffer.from(hkdfSync('sha256', material, 'petcare-data-v2', purpose, 32));
}

function v1Key(material: string, purpose: string): Buffer {
  return createHash('sha256').update(`petcare:${purpose}:${material}`).digest();
}

function open(key: Buffer, purpose: string, iv: string, tag: string, enc: string): string {
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  d.setAAD(Buffer.from(purpose));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
}

export function encryptData(purpose: string, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', v2Key(currentMaterial(), purpose), iv);
  c.setAAD(Buffer.from(purpose));
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v2', iv, c.getAuthTag(), enc].map((b) => (typeof b === 'string' ? b : b.toString('base64url'))).join('.');
}

export function decryptData(purpose: string, blob: string): string {
  const [v, iv, tag, enc] = blob.split('.');
  if ((v !== 'v1' && v !== 'v2') || !iv || !tag || !enc) throw new Error('Unsupported ciphertext');
  const derive = v === 'v2' ? v2Key : v1Key;
  let last: unknown;
  for (const m of materials()) {
    try {
      return open(derive(m, purpose), purpose, iv, tag, enc);
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error('Decryption failed');
}

/** True when a ciphertext is not in the current format or was produced with a previous key (re-encrypt it). */
export function needsReencryption(purpose: string, blob: string): boolean {
  if (!blob.startsWith('v2.')) return true;
  const [, iv, tag, enc] = blob.split('.');
  try {
    open(v2Key(currentMaterial(), purpose), purpose, iv, tag, enc);
    return false;
  } catch {
    return true;
  }
}
