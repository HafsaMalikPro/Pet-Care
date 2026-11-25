import { createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { decryptData, encryptData } from '../../common/utils/data-crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.replace(/=+$/, '').toUpperCase();
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const c of clean) {
    const idx = B32.indexOf(c);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** RFC 6238 TOTP (SHA-1, 6 digits, 30s step). */
export function totp(secretB32: string, at = Date.now(), step = 30): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / step)));
  const h = createHmac('sha1', base32Decode(secretB32)).update(counter).digest();
  const offset = h[h.length - 1] & 0xf;
  const code = ((h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString();
  return code.padStart(6, '0');
}

/**
 * Returns the matched 30-second time step, or null. Every candidate in the window is compared in constant time
 * (SEC-05). Callers that authenticate must also reject a step that was already used (see AuthService.consumeTotp).
 */
export function matchTotp(secretB32: string, code: string, window = 1, at = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const given = Buffer.from(code);
  let matched: number | null = null;
  for (let w = -window; w <= window; w++) {
    const t = at + w * 30_000;
    if (timingSafeEqual(Buffer.from(totp(secretB32, t)), given) && matched === null) matched = Math.floor(t / 30_000);
  }
  return matched;
}

export function verifyTotp(secretB32: string, code: string, window = 1): boolean {
  return matchTotp(secretB32, code, window) !== null;
}

export const newTotpSecret = () => base32Encode(randomBytes(20));

/**
 * MFA secrets are encrypted at rest with AES-256-GCM through the shared data-crypto module (HKDF-derived,
 * purpose-bound key, rotation support). Secrets written before 2026-11-25 use the legacy three-part format and stay
 * readable; they are re-encrypted in the new format at the next successful sign-in (AuthService).
 */
const MFA_PURPOSE = 'mfa-secret';
export function encryptSecret(plain: string): string {
  return encryptData(MFA_PURPOSE, plain);
}
export function isLegacySecret(blob: string): boolean {
  return !blob.startsWith('v2.');
}
export function decryptSecret(blob: string): string {
  if (!isLegacySecret(blob)) return decryptData(MFA_PURPOSE, blob);
  const legacyKey = createHash('sha256').update(`mfa:${process.env.MFA_ENCRYPTION_KEY ?? process.env.JWT_ACCESS_SECRET}`).digest();
  const [iv, tag, enc] = blob.split('.').map((s) => Buffer.from(s, 'base64url'));
  const d = createDecipheriv('aes-256-gcm', legacyKey, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
