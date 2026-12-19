import express from 'express';
import crypto from 'node:crypto';
import { getStore } from '../store/index.js';
import { hashPassword, verifyPassword, needsRehash, issueSession, clearSession, requireAuth, publicUser, COOKIE_NAME } from '../auth.js';
import { hit, block, blockedFor, reset as resetLimit, WINDOWS } from '../ratelimit.js';
import { validEmail, normalizeEmail, passwordProblem, PASSWORD_HINT } from '../validate.js';
import { logAccessEvent } from '../visits.js';
import { usageFor } from './chat.js';
import { mailConfigured, sendVerificationEmail } from '../mailer.js';
import { newCode, newSalt, hashCode, sameCode, CODE_TTL_SECONDS, MAX_ATTEMPTS, RESENDS_PER_HOUR } from '../verify.js';

const router = express.Router();

const LANGS = ['ar', 'en'];

const THEMES = ['dark', 'light'];

/** Limits. Per IP stops spray from one host; per email stops one account being hammered. */
const LIMITS = {
  registerIp: { limit: 5, windowMs: WINDOWS.hour },
  registerEmail: { limit: 3, windowMs: WINDOWS.hour },
  loginIp: { limit: 30, windowMs: WINDOWS.quarterHour },
  loginEmail: { limit: 10, windowMs: WINDOWS.quarterHour },
  verifyIp: { limit: 20, windowMs: WINDOWS.quarterHour },
  verifyEmail: { limit: 10, windowMs: WINDOWS.quarterHour },
  failuresBeforeLock: 5,
  lockMs: WINDOWS.quarterHour,
};

const ipOf = (req) => String(req.ip || req.socket?.remoteAddress || 'unknown');

function tooMany(res, retryAfterMs) {
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  res.setHeader('Retry-After', String(seconds));
  return res.status(429).json({
    error: 'rate_limited',
    message: 'Too many attempts. Try again shortly.',
    retryAfter: seconds,
  });
}

function validateSignup({ name, email, password }) {
  const errors = {};
  if (!name || String(name).trim().length < 2) errors.name = 'Name must be at least 2 characters';
  if (!validEmail(email)) errors.email = 'Enter a valid email address';
  const problem = passwordProblem(password);
  if (problem) errors.password = PASSWORD_HINT;
  return errors;
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/**
 * Make a fresh code for this account, store only its hash, and mail it.
 * Any earlier unused code stops working.
 */
async function sendCodeTo(store, user, lang) {
  const code = newCode();
  const salt = newSalt();
  const expiresAt = new Date(Date.now() + CODE_TTL_SECONDS * 1000).toISOString();
  await store.createEmailCode({
    id: `emc_${crypto.randomUUID()}`,
    userId: user.id,
    salt,
    codeHash: hashCode(code, salt),
    expiresAt,
  });
  const sent = await sendVerificationEmail({ to: user.email, name: user.name, code, lang: lang || user.lang });
  return sent;
}

router.post(
  '/auth/register',
  wrap(async (req, res) => {
    const store = await getStore();
    const settings = await store.getSettings();
    if (settings.registration_open === 'false') {
      return res.status(403).json({ error: 'registration_closed', message: 'New signups are closed' });
    }

    const email = normalizeEmail(req.body?.email);
    const ip = ipOf(req);

    const ipLimit = hit(`register:ip:${ip}`, LIMITS.registerIp);
    if (!ipLimit.allowed) return tooMany(res, ipLimit.retryAfterMs);
    const emailLimit = hit(`register:email:${email}`, LIMITS.registerEmail);
    if (!emailLimit.allowed) return tooMany(res, emailLimit.retryAfterMs);

    const { name, password, lang } = req.body || {};
    const errors = validateSignup({ name, email, password });
    if (Object.keys(errors).length) {
      return res.status(400).json({ error: 'validation', errors, message: PASSWORD_HINT });
    }

    if (await store.getUserByEmail(email)) {
      return res.status(409).json({ error: 'email_taken', errors: { email: 'This email is already registered' } });
    }

    // Plain sign-up: email + password, account active immediately.
    // (The email-code flow is retired; see the 410 handlers below.)
    const user = await store.createUser({
      name: String(name).trim(),
      email,
      passwordHash: hashPassword(String(password)),
      lang: LANGS.includes(lang) ? lang : 'ar',
    });
    await store.setEmailVerified(user.id, true);

    await issueSession(res, user.id);
    logAccessEvent(req, { user, kind: 'signup', path: '/register' });
    res.status(201).json({ user: publicUser({ ...user, email_verified: 1 }) });
  })
);

router.post(
  '/auth/login',
  wrap(async (req, res) => {
    const store = await getStore();
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || '');
    const ip = ipOf(req);

    if (!email || !password) {
      return res.status(400).json({ error: 'validation', message: 'Email and password required' });
    }

    // Lockout checked before anything else, so a locked account cannot be probed.
    const lockKey = `login:lock:${email}:${ip}`;
    const lockLeft = blockedFor(lockKey);
    if (lockLeft) return tooMany(res, lockLeft);

    const ipLimit = hit(`login:ip:${ip}`, LIMITS.loginIp);
    if (!ipLimit.allowed) return tooMany(res, ipLimit.retryAfterMs);
    const emailLimit = hit(`login:email:${email}`, LIMITS.loginEmail);
    if (!emailLimit.allowed) return tooMany(res, emailLimit.retryAfterMs);

    const user = await store.getUserByEmail(email);
    const ok = user && verifyPassword(password, user.password_hash);

    if (!ok) {
      const failures = hit(`login:fail:${email}:${ip}`, {
        limit: LIMITS.failuresBeforeLock,
        windowMs: WINDOWS.quarterHour,
      });
      if (!failures.allowed) {
        block(lockKey, LIMITS.lockMs);
        return tooMany(res, LIMITS.lockMs);
      }
      // Same answer for unknown email and wrong password: no account enumeration.
      return res.status(401).json({ error: 'invalid_credentials', message: 'Wrong email or password' });
    }

    if (user.disabled) {
      return res.status(403).json({ error: 'account_disabled', message: 'This account is disabled' });
    }


    resetLimit(`login:fail:${email}:${ip}`);
    resetLimit(lockKey);

    // Silent upgrade: an account created under the old cost is re-hashed with
    // the current one the first time it signs in. Never blocks the response.
    if (needsRehash(user.password_hash)) {
      store.setPasswordHash(user.id, hashPassword(password)).catch(() => {});
    }

    // Rotate the session on sign-in (no session fixation): drop any old cookie.
    const previous = req.cookies?.[COOKIE_NAME];
    if (previous) await store.deleteSession(previous);

    await issueSession(res, user.id);
    logAccessEvent(req, { user, kind: 'login', path: '/login' });
    if (user.is_admin) {
      await store.logAdminLogin({ userId: user.id, email: user.email, ip });
    }
    res.json({ user: publicUser(user) });
  })
);

router.post(
  '/auth/logout',
  wrap(async (req, res) => {
    await clearSession(req, res);
    res.json({ ok: true });
  })
);

/**
 * The signed-in user's own usage: messages left today (rolling 24h), when the
 * counter drops, and every other cap that applies to them. Computed on the
 * server, from the messages table - the browser never decides a limit.
 */
router.get(
  '/usage',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const usage = await usageFor(store, req.user.id);
    res.setHeader('Cache-Control', 'no-store');
    res.json(usage);
  })
);

router.post(
  '/auth/verify-email',
  wrap(async (req, res) => {
    return res.status(410).json({ error: 'email_codes_retired', message: 'Email confirmation codes are no longer used.' });
    const store = await getStore();
    const email = normalizeEmail(req.body?.email);
    const code = String(req.body?.code || '').replace(/\s+/g, '');
    const ip = ipOf(req);

    const ipLimit = hit(`verify:ip:${ip}`, LIMITS.verifyIp);
    if (!ipLimit.allowed) return tooMany(res, ipLimit.retryAfterMs);
    const emailLimit = hit(`verify:email:${email}`, LIMITS.verifyEmail);
    if (!emailLimit.allowed) return tooMany(res, emailLimit.retryAfterMs);

    if (!email || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: 'invalid_code', message: 'Enter the 6-digit code from the email' });
    }

    const user = await store.getUserByEmail(email);
    if (!user) return res.status(400).json({ error: 'invalid_code', message: 'That code is not valid' });
    if (user.email_verified) return res.status(409).json({ error: 'already_verified', message: 'This email is already confirmed' });
    if (user.disabled) return res.status(403).json({ error: 'account_disabled', message: 'This account is disabled' });

    const row = await store.activeEmailCode(user.id);
    if (!row) return res.status(400).json({ error: 'code_expired', message: 'That code expired. Ask for a new one.' });
    if (Number(row.attempts) >= MAX_ATTEMPTS) {
      return res.status(429).json({ error: 'too_many_attempts', message: 'Too many wrong codes. Ask for a new one.' });
    }

    if (!sameCode(hashCode(code, row.salt), row.code_hash)) {
      await store.bumpEmailCodeAttempts(row.id);
      const left = Math.max(0, MAX_ATTEMPTS - Number(row.attempts) - 1);
      return res.status(400).json({ error: 'invalid_code', attemptsLeft: left, message: 'That code is not valid' });
    }

    await store.consumeEmailCode(row.id);
    await store.setEmailVerified(user.id, true);
    const fresh = await store.getUserById(user.id);

    const previous = req.cookies?.[COOKIE_NAME];
    if (previous) await store.deleteSession(previous);
    await issueSession(res, fresh.id);
    logAccessEvent(req, { user: fresh, kind: 'login', path: '/verify-email' });
    res.json({ user: publicUser(fresh) });
  })
);

router.post(
  '/auth/resend-verification',
  wrap(async (req, res) => {
    return res.status(410).json({ error: 'email_codes_retired', message: 'Email confirmation codes are no longer used.' });
    const store = await getStore();
    const email = normalizeEmail(req.body?.email);
    const ip = ipOf(req);

    if (!mailConfigured()) {
      return res.status(503).json({ error: 'mail_not_configured', message: 'Email confirmation is not available right now.' });
    }

    const ipLimit = hit(`resend:ip:${ip}`, { limit: 10, windowMs: WINDOWS.hour });
    if (!ipLimit.allowed) return tooMany(res, ipLimit.retryAfterMs);

    const user = email ? await store.getUserByEmail(email) : null;
    // Same answer either way: no account enumeration.
    if (!user || user.email_verified) {
      return res.json({ ok: true, mailSent: false });
    }

    const recent = await store.countEmailCodesSince(user.id, new Date(Date.now() - WINDOWS.hour).toISOString());
    if (recent >= RESENDS_PER_HOUR) {
      return res.status(429).json({
        error: 'resend_limit',
        message: 'You can ask for 3 codes an hour. Try again later.',
        retryAfter: Math.ceil(WINDOWS.hour / 1000),
      });
    }

    const sent = await sendCodeTo(store, user);
    if (!sent.sent) {
      return res.status(502).json({ error: 'mail_failed', message: 'We could not send the email. Try again.' });
    }
    res.json({ ok: true, mailSent: true, remaining: Math.max(0, RESENDS_PER_HOUR - recent - 1) });
  })
);

router.post(
  '/auth/change-email',
  wrap(async (req, res) => {
    return res.status(410).json({ error: 'email_codes_retired', message: 'Email confirmation codes are no longer used.' });
    const store = await getStore();
    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || '');
    const newEmail = normalizeEmail(req.body?.newEmail);

    if (!mailConfigured()) {
      return res.status(503).json({ error: 'mail_not_configured', message: 'Email confirmation is not available right now.' });
    }

    const user = email ? await store.getUserByEmail(email) : null;
    if (!user || !user.password_hash || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'invalid_credentials', message: 'Wrong email or password' });
    }
    if (user.email_verified) {
      return res.status(409).json({ error: 'already_verified', message: 'This email is already confirmed' });
    }
    if (!validEmail(newEmail)) {
      return res.status(400).json({ error: 'validation', errors: { email: 'Enter a valid email address' } });
    }
    if (newEmail === user.email) {
      return res.status(400).json({ error: 'same_email', message: 'That is already your email' });
    }
    if (await store.getUserByEmail(newEmail)) {
      return res.status(409).json({ error: 'email_taken', errors: { email: 'This email is already registered' } });
    }

    const updated = await store.setUserEmail(user.id, newEmail);
    const sent = await sendCodeTo(store, updated || { ...user, email: newEmail });
    if (!sent.sent) {
      return res.status(502).json({ error: 'mail_failed', message: 'We could not send the email. Try again.' });
    }
    res.json({ ok: true, email: newEmail, mailSent: true });
  })
);

router.get('/auth/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'unauthorized' });
  res.json({ user: publicUser(req.user) });
});

router.patch(
  '/settings',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const { name, lang, theme, systemPrompt, privacyAck } = req.body || {};
    const patch = {};
    if (typeof name === 'string' && name.trim().length >= 2) patch.name = name.trim().slice(0, 60);
    if (LANGS.includes(lang)) patch.lang = lang;
    if (THEMES.includes(theme)) patch.theme = theme;
    if (typeof systemPrompt === 'string') patch.system_prompt = systemPrompt.slice(0, 4000);
    if (typeof privacyAck === 'boolean') patch.privacy_ack = privacyAck ? 1 : 0;

    const updated = await store.updateUser(req.user.id, patch);
    res.json({ user: publicUser(updated) });
  })
);

router.post(
  '/settings/password',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const user = await store.getUserById(req.user.id);
    if (!user) return res.status(401).json({ error: 'unauthorized' });

    const hasPassword = Boolean(user.password_hash);
    if (hasPassword && !verifyPassword(currentPassword, user.password_hash)) {
      return res.status(401).json({ error: 'invalid_credentials', message: 'Current password is wrong' });
    }
    const problem = passwordProblem(newPassword);
    if (problem) {
      return res.status(400).json({ error: 'validation', message: PASSWORD_HINT });
    }
    if (hasPassword && currentPassword === newPassword) {
      return res.status(400).json({ error: 'same_password', message: 'Choose a different password' });
    }

    await store.setPasswordHash(user.id, hashPassword(newPassword));
    await store.deleteOtherSessions(user.id, req.cookies?.[COOKIE_NAME]);
    logAccessEvent(req, { user, kind: 'login', path: '/password-change' });
    res.json({ ok: true });
  })
);

router.delete(
  '/account',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const { confirm } = req.body || {};
    if (confirm !== req.user.email) return res.status(400).json({ error: 'confirm_required' });
    await store.deleteUser(req.user.id);
    await clearSession(req, res);
    res.json({ ok: true });
  })
);

export default router;
