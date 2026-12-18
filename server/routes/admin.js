/**
 * Admin panel: server-rendered page gate + JSON API.
 *
 * Rules baked in here:
 *  - only users with is_admin can reach anything, and a non-admin gets 404
 *    (never 403) so the panel's existence is not disclosed;
 *  - every check runs on the server, not in the browser;
 *  - passwords and API keys are never read or returned;
 *  - admin routes are rate limited and admin logins are audited.
 */
import express from 'express';
import path from 'node:path';
import { ROOT } from '../env.js';
import { requireAuth } from '../auth.js';
import { getStore } from '../store/index.js';
import { clearSettingsCache } from './chat.js';

const router = express.Router();
const PUBLIC_DIR = path.join(ROOT, 'public');

/** 404 for everyone who is not an admin - same response as an unknown route. */
function requireAdmin(req, res, next) {
  if (!req.user || !req.user.is_admin) {
    return res.status(404).type('html').sendFile(path.join(PUBLIC_DIR, '404.html'));
  }
  next();
}

const buckets = new Map();
function adminRateLimited(userId) {
  const now = Date.now();
  const hits = (buckets.get(userId) || []).filter((t) => now - t < 60_000);
  hits.push(now);
  buckets.set(userId, hits);
  return hits.length > 60;
}

// /admin, /admin/ and the raw file name all go through the same gate, so the
// panel cannot be fetched as a static file by someone who is not an admin.
router.get(['/admin', '/admin/', '/admin.html'], requireAdmin, (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(PUBLIC_DIR, 'admin.html'));
});

const api = express.Router();
api.use(requireAuth, requireAdmin);
api.use((req, res, next) => {
  if (adminRateLimited(req.user.id)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Too many admin requests' });
  }
  next();
});

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

api.get(
  '/overview',
  wrap(async (_req, res) => {
    const store = await getStore();
    const [stats, settings, logins, users] = await Promise.all([
      store.adminStats(),
      store.getSettings(),
      store.listAdminLogins(25),
      store.listUsers({ limit: 200 }),
    ]);
    res.json({ stats, settings, logins, users });
  })
);

api.get(
  '/users',
  wrap(async (req, res) => {
    const store = await getStore();
    const users = await store.listUsers({ search: String(req.query.search || ''), limit: 200 });
    res.json({ users });
  })
);

api.post(
  '/users/:id/disable',
  wrap(async (req, res) => {
    const store = await getStore();
    const disabled = !!req.body?.disabled;
    const target = await store.getUserById(req.params.id);
    if (!target) return res.status(404).json({ error: 'not_found' });
    if (target.is_admin) return res.status(400).json({ error: 'cannot_modify_admin' });
    await store.setUserDisabled(target.id, disabled);
    res.json({ ok: true, disabled });
  })
);

api.delete(
  '/users/:id',
  wrap(async (req, res) => {
    const store = await getStore();
    const target = await store.getUserById(req.params.id);
    if (!target) return res.status(404).json({ error: 'not_found' });
    if (target.is_admin) return res.status(400).json({ error: 'cannot_modify_admin' });
    await store.deleteUser(target.id);
    res.json({ ok: true });
  })
);

api.get(
  '/conversations',
  wrap(async (req, res) => {
    const store = await getStore();
    const conversations = await store.listAllConversations({
      search: String(req.query.search || ''),
      limit: 200,
    });
    res.json({ conversations });
  })
);

api.get(
  '/conversations/:id',
  wrap(async (req, res) => {
    const store = await getStore();
    const conv = await store.getConversationById(req.params.id);
    if (!conv) return res.status(404).json({ error: 'not_found' });
    const messages = await store.listMessages(conv.id);
    const owner = await store.getUserById(conv.user_id);
    res.json({
      conversation: {
        id: conv.id,
        title: conv.title,
        updatedAt: conv.updated_at,
        deletedAt: conv.deleted_at || null,
      },
      owner: owner ? { email: owner.email, name: owner.name } : null,
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        status: m.status,
        model: m.model,
        createdAt: m.createdAt,
      })),
    });
  })
);

api.patch(
  '/settings',
  wrap(async (req, res) => {
    const store = await getStore();
    const allowed = ['site_name', 'default_model', 'default_system_prompt', 'registration_open'];
    const patch = {};
    for (const key of allowed) {
      if (typeof req.body?.[key] === 'string') patch[key] = req.body[key].slice(0, 4000);
    }
    const settings = await store.setSettings(patch);
    clearSettingsCache(); // chat.js caches site settings for 5s
    res.json({ settings });
  })
);

router.use('/api/admin', api);

export default router;
