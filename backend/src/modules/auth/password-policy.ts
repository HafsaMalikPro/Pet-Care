import { createHash } from 'crypto';
import { Logger } from '@nestjs/common';
import { Errors } from '../../common/errors';

/**
 * Rejects guessable passwords beyond the length/character rule:
 * - passwords built on the most common password stems (password, welcome, qwerty…) or the service name,
 * - passwords containing the user's email name or first/last name,
 * - optionally, passwords found in known breaches via the Have I Been Pwned range API (k-anonymity:
 *   only the first 5 hex chars of the SHA-1 hash leave the server). Enable with PASSWORD_BREACH_CHECK=hibp.
 *   The breach check fails open (network errors don't block sign-up).
 */
const COMMON_STEMS = [
  'password', 'passw0rd', 'pa55word', 'welcome', 'qwerty', 'qwertyuiop', 'asdfgh', 'zxcvbn', 'letmein', 'iloveyou', 'admin', 'administrator',
  'monkey', 'dragon', 'sunshine', 'football', 'baseball', 'princess', 'master', 'shadow', 'superman', 'batman', 'trustno1', 'starwars',
  'abc123', 'abcdef', 'abcd1234', 'changeme', 'secret', 'login', 'hello', 'freedom', 'whatever', 'computer', 'michael', 'jennifer',
  'petcare', 'puppy', 'kitten', 'doggy', 'summer', 'winter', 'spring', 'autumn', 'january', 'december', 'default', 'test', 'demo',
  '123456', '1234567890', '0987654321', '111111', '000000', '121212', '123123', 'aaaaaa',
];
const MIN_UNIQUE_CHARS = 5;

function stem(pw: string) {
  return pw.toLowerCase().replace(/[\d\W_]+$/g, '').replace(/^[\d\W_]+/g, '');
}

export async function assertPasswordAcceptable(password: string, ctx: { email?: string; firstName?: string; lastName?: string } = {}) {
  const lower = password.toLowerCase();
  const s = stem(password);
  if (new Set(lower).size < MIN_UNIQUE_CHARS) throw Errors.invalid('PASSWORD_TOO_SIMPLE', 'Choose a password with more varied characters');
  if (COMMON_STEMS.some((c) => s === c || (c.length >= 6 && lower.includes(c) && lower.length - c.length < 6))) {
    throw Errors.invalid('PASSWORD_TOO_COMMON', 'This password is too common. Choose something harder to guess, such as a short phrase.');
  }
  const personal = [ctx.email?.split('@')[0], ctx.firstName, ctx.lastName].filter((x): x is string => Boolean(x && x.length >= 4)).map((x) => x.toLowerCase());
  if (personal.some((p) => lower.includes(p))) throw Errors.invalid('PASSWORD_PERSONAL', 'Your password shouldn’t contain your name or email address');
  if (process.env.PASSWORD_BREACH_CHECK === 'hibp' && (await isBreached(password))) {
    throw Errors.invalid('PASSWORD_BREACHED', 'This password has appeared in a known data breach. Please choose a different one.');
  }
}

const logger = new Logger('PasswordPolicy');
async function isBreached(password: string): Promise<boolean> {
  const sha1 = createHash('sha1').update(password).digest('hex').toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, { headers: { 'Add-Padding': 'true', 'User-Agent': 'PetCare-password-check' }, signal: AbortSignal.timeout(3000) });
    if (!res.ok) return false;
    const body = await res.text();
    return body.split('\n').some((line) => { const [h, n] = line.trim().split(':'); return h === suffix && Number(n) > 0; });
  } catch (e) {
    logger.warn(`Breach check unavailable: ${(e as Error).message}`);
    return false;
  }
}
