/**
 * Small in-memory rate limiter and lockout store.
 *
 * The app runs as a single Node process on Render, so process memory is the
 * right scope. If it is ever scaled to several instances, move these buckets to
 * Redis or Postgres (same keys) - the call sites do not change.
 *
 * Keys are things like `login:ip:1.2.3.4` or `login:email:a@b.c`. Nothing here
 * stores a password, a message, or anything a user typed beyond the email that
 * is already an account identifier.
 */

const buckets = new Map();
const MAX_BUCKETS = 20_000;

function prune(now) {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [key, bucket] of buckets) {
    const last = bucket.hits[bucket.hits.length - 1] || 0;
    if (bucket.blockedUntil < now && now - last > 3_600_000) buckets.delete(key);
  }
}

/**
 * Count one attempt against a key.
 * @returns {{allowed: boolean, retryAfterMs: number, remaining: number}}
 */
export function hit(key, { limit, windowMs }) {
  const now = Date.now();
  prune(now);

  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { hits: [], blockedUntil: 0 };
    buckets.set(key, bucket);
  }

  if (bucket.blockedUntil > now) {
    return { allowed: false, retryAfterMs: bucket.blockedUntil - now, remaining: 0 };
  }

  bucket.hits = bucket.hits.filter((t) => now - t < windowMs);
  bucket.hits.push(now);

  const allowed = bucket.hits.length <= limit;
  return {
    allowed,
    retryAfterMs: allowed ? 0 : Math.max(1000, windowMs - (now - bucket.hits[0])),
    remaining: Math.max(0, limit - bucket.hits.length),
  };
}

/** Block a key for a fixed time (used after repeated failed sign-ins). */
export function block(key, ms) {
  const now = Date.now();
  const bucket = buckets.get(key) || { hits: [], blockedUntil: 0 };
  bucket.blockedUntil = now + ms;
  bucket.hits = [];
  buckets.set(key, bucket);
}

/** True when the key is currently locked out. */
export function blockedFor(key) {
  const bucket = buckets.get(key);
  if (!bucket) return 0;
  const left = bucket.blockedUntil - Date.now();
  return left > 0 ? left : 0;
}

/** Clear a key (successful sign-in, or after a password reset). */
export function reset(key) {
  buckets.delete(key);
}

export const WINDOWS = {
  hour: 3_600_000,
  quarterHour: 900_000,
  tenMinutes: 600_000,
};
