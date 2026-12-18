/**
 * ZAYA AI - authentication helpers.
 * Password hashing: bcrypt (bcryptjs, pure JS - no native build).
 * Sessions: random 256-bit token in an httpOnly, SameSite=Lax cookie,
 * stored server-side so they can be revoked on logout.
 */
import bcrypt from 'bcryptjs';
import { getStore } from './store/index.js';

export const COOKIE_NAME = 'zaya_session';

export const hashPassword = (plain) => bcrypt.hashSync(plain, 10);
export const verifyPassword = (plain, hash) => bcrypt.compareSync(plain, hash);

export async function issueSession(res, userId) {
  const store = await getStore();
  const { token, expiresAt } = await store.createSession(userId);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === '1',
    path: '/',
    maxAge: 30 * 24 * 3600 * 1000,
    expires: new Date(expiresAt),
  });
  return token;
}

export async function clearSession(req, res) {
  const store = await getStore();
  const token = req.cookies?.[COOKIE_NAME];
  await store.deleteSession(token);
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

/** Attaches req.user when a valid session cookie is present. Never blocks. */
export async function attachUser(req, _res, next) {
  try {
    const token = req.cookies?.[COOKIE_NAME];
    if (token) {
      const store = await getStore();
      const user = await store.sessionUser(token);
      if (user) req.user = user;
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
  createdAt: u.created_at,
});
