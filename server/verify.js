/**
 * Email verification codes.
 *
 * A code is 6 digits, hashed with a per-code random salt before it is stored,
 * expires after 15 minutes, allows a handful of guesses, and is single use.
 */
import crypto from 'node:crypto';

export const CODE_TTL_SECONDS = 15 * 60;
export const MAX_ATTEMPTS = 5;
export const RESENDS_PER_HOUR = 3;

export function newCode() {
  // 000000-999999, uniformly distributed.
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashCode(code, salt) {
  return crypto.createHash('sha256').update(`${salt}:${String(code).trim()}`).digest('hex');
}

export function sameCode(a, b) {
  const bufA = Buffer.from(String(a), 'hex');
  const bufB = Buffer.from(String(b), 'hex');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export const newSalt = () => crypto.randomBytes(16).toString('hex');
