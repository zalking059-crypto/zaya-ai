import express from 'express';
import { getStore } from '../store/index.js';
import { hashPassword, verifyPassword, issueSession, clearSession, requireAuth, publicUser } from '../auth.js';

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LANGS = ['ar', 'en'];
const THEMES = ['dark', 'light'];

function validateSignup({ name, email, password }) {
  const errors = {};
  if (!name || String(name).trim().length < 2) errors.name = 'Name must be at least 2 characters';
  if (!email || !EMAIL_RE.test(String(email).trim())) errors.email = 'Enter a valid email address';
  if (!password || String(password).length < 8) errors.password = 'Password must be at least 8 characters';
  return errors;
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.post(
  '/auth/register',
  wrap(async (req, res) => {
    const store = await getStore();
    const { name, email, password, lang } = req.body || {};
    const errors = validateSignup({ name, email, password });
    if (Object.keys(errors).length) return res.status(400).json({ error: 'validation', errors });

    if (await store.getUserByEmail(email)) {
      return res.status(409).json({ error: 'email_taken', errors: { email: 'This email is already registered' } });
    }

    const user = await store.createUser({
      name,
      email,
      passwordHash: hashPassword(String(password)),
      lang: LANGS.includes(lang) ? lang : 'ar',
    });
    await issueSession(res, user.id);
    res.status(201).json({ user: publicUser(user) });
  })
);

router.post(
  '/auth/login',
  wrap(async (req, res) => {
    const store = await getStore();
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'validation', message: 'Email and password required' });

    const user = await store.getUserByEmail(email);
    if (!user || !verifyPassword(String(password), user.password_hash)) {
      return res.status(401).json({ error: 'invalid_credentials', message: 'Wrong email or password' });
    }
    await issueSession(res, user.id);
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
