import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

/**
 * AES-256-GCM for application-level encryption of sensitive data at rest (e.g. queued email bodies).
 * Each purpose gets its own derived key. Key material: DATA_ENCRYPTION_KEY (falls back to MFA_ENCRYPTION_KEY,
 * then the JWT secret for development).
 */
function key(purpose: string): Buffer {
  const material = process.env.DATA_ENCRYPTION_KEY || process.env.MFA_ENCRYPTION_KEY || process.env.JWT_ACCESS_SECRET || '';
  if (!material) throw new Error('No encryption key material configured');
  return createHash('sha256').update(`petcare:${purpose}:${material}`).digest();
}

export function encryptData(purpose: string, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(purpose), iv);
  c.setAAD(Buffer.from(purpose));
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), enc].map((b) => (typeof b === 'string' ? b : b.toString('base64url'))).join('.');
}

export function decryptData(purpose: string, blob: string): string {
  const [v, iv, tag, enc] = blob.split('.');
  if (v !== 'v1' || !iv || !tag || !enc) throw new Error('Unsupported ciphertext');
  const d = createDecipheriv('aes-256-gcm', key(purpose), Buffer.from(iv, 'base64url'));
  d.setAAD(Buffer.from(purpose));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
}
