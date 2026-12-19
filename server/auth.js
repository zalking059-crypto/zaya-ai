/**
 * ZAYA AI - authentication helpers.
 * Password hashing: bcrypt (bcryptjs, pure JS - no native build).
 * Sessions: random 256-bit token in an httpOnly, SameSite=Lax cookie, stored
 * server-side so they can be revoked on logout or when an account is disabled.
 * Cookies are Secure whenever the app runs in production (HTTPS on Render).
 */
import bcrypt from 'bcryptjs';
import { getStore } from './store/index.js';

export const COOKIE_NAME = 'zaya_session';
const SESSION_DAYS = Number(process.env.SESSION_DAYS || 30);
const secureCookies = process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === '1';

// Cost 12: ~4x the work of 10 for an attacker, still under ~250ms here.
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS || 12);

export const hashPassword = (plain) => bcrypt.hashSync(plain, BCRYPT_ROUNDS);
export const verifyPassword = (plain, hash) => bcrypt.compareSync(plain, hash);

/**
 * True when a stored hash was made with a weaker cost than we use now.
 * The login route re-hashes on the spot, so old accounts get upgraded on their
 * next sign-in without anyone being asked to change a password.
 */
export const needsRehash = (hash) => {
  try {
    return bcrypt.getRounds(String(hash)) < BCRYPT_ROUNDS;
  } catch {
    return true;
  }
};

function setSessionCookie(res, token, expiresAt) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookies,
    path: '/',
    maxAge: SESSION_DAYS * 24 * 3600 * 1000,
    expires: new Date(expiresAt),
  });
}

export async function issueSession(res, userId) {
  const store = await getStore();
  const { token, expiresAt } = await store.createSession(userId, SESSION_DAYS);
  setSessionCookie(res, token, expiresAt);
  return token;
}

export async function clearSession(req, res) {
  const store = await getStore();
  const token = req.cookies?.[COOKIE_NAME];
  await store.deleteSession(token);
  res.clearCookie(COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'lax', secure: secureCookies });
}

/** Sliding expiry: renew at most once an hour per token, not on every request. */
const lastRenewal = new Map();

export async function attachUser(req, res, next) {
  try {
    const token = req.cookies?.[COOKIE_NAME];
    if (token) {
      const store = await getStore();
      const user = await store.sessionUser(token);
      if (user && !user.disabled) {
        req.user = user;
        if (Date.now() - (lastRenewal.get(token) || 0) > 3_600_000) {
          lastRenewal.set(token, Date.now());
          if (lastRenewal.size > 10_000) lastRenewal.clear();
          const expiresAt = await store.renewSession(token, SESSION_DAYS);
          if (expiresAt) setSessionCookie(res, token, expiresAt);
        }
      }
    }
  } catch (err) {
    console.error(`[zaya] session lookup failed: ${err?.code || err?.name || 'ERROR'}`);
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
  next();
}

export const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  lang: u.lang,
  theme: u.theme,
  systemPrompt: u.system_prompt || '',
  privacyAck: !!u.privacy_ack,
  isAdmin: !!u.is_admin,
  disabled: !!u.disabled,
  emailVerified: u.email_verified === undefined ? true : !!u.email_verified,
  createdAt: u.created_at,
});
