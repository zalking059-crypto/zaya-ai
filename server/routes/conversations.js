import express from 'express';
import { requireAuth } from '../auth.js';
import { getStore } from '../store/index.js';

const router = express.Router();

// Kept in step with server/routes/chat.js: one account cannot grow without bound.
const MAX_CONVERSATIONS_PER_USER = Number(process.env.MAX_CONVERSATIONS_PER_USER || 200);

const shape = (c) => ({
  id: c.id,
  title: c.title,
  createdAt: c.created_at,
  updatedAt: c.updated_at,
});

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.get(
  '/conversations',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    res.json({ conversations: await store.listConversations(req.user.id) });
  })
);

router.post(
  '/conversations',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    if ((await store.countConversations(req.user.id)) >= MAX_CONVERSATIONS_PER_USER) {
      return res.status(400).json({
        error: 'conversation_limit',
        message: 'Conversation limit reached. Delete an old chat to start a new one.',
      });
    }
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim() : 'New chat';
    const conv = await store.createConversation(req.user.id, title.slice(0, 120));
    res.status(201).json({ conversation: shape(conv), messages: [] });
  })
);

router.get(
  '/conversations/:id',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const conv = await store.getConversation(req.params.id, req.user.id);
    if (!conv) return res.status(404).json({ error: 'not_found' });
    res.json({ conversation: shape(conv), messages: await store.listMessages(conv.id) });
  })
);

router.patch(
  '/conversations/:id',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const conv = await store.getConversation(req.params.id, req.user.id);
    if (!conv) return res.status(404).json({ error: 'not_found' });
    const title = String(req.body?.title || '').trim();
    if (!title) return res.status(400).json({ error: 'validation', message: 'Title cannot be empty' });
    const updated = await store.renameConversation(conv.id, req.user.id, title);
    res.json({ conversation: shape(updated) });
  })
);

router.delete(
  '/conversations/:id',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const ok = await store.deleteConversation(req.params.id, req.user.id);
    if (!ok) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  })
);

/* ------------------------------------------------------------- exporting */
/**
 * A conversation as plain Markdown: readable anywhere, easy to keep, and no
 * dependency on this server. `?format=json` gives the raw rows instead.
 */
const asMarkdown = (conv, messages) => {
  // Conversations come from two shapes: getConversation (created_at) and
  // listConversations (createdAt). A bad date must never break an export.
  let when = '';
  try {
    const raw = conv.created_at || conv.createdAt;
    when = raw ? new Date(raw).toISOString().slice(0, 16).replace('T', ' ') : '';
  } catch {
    when = '';
  }
  const lines = [`# ${conv.title}`, ''];
  if (when) lines.push(`- التاريخ: ${when}`, '');
  for (const m of messages) {
    const who = m.role === 'user' ? '👤 المستخدم' : '🤖 ZAYA AI';
    lines.push(`## ${who}`, '', String(m.content || '').trim(), '');
  }
  return lines.join('\n');
};

const asPlain = (conv, messages) =>
  messages
    .map((m) => `${m.role === 'user' ? 'المستخدم' : 'ZAYA AI'}: ${String(m.content || '').trim()}`)
    .join('\n\n');

const stamp = () => new Date().toISOString().slice(0, 10);

const fileName = (title, ext) => {
  const base = String(title || 'zaya-chat')
    .replace(/[\\/:*?"<>|\n\r]+/g, ' ')
    .trim()
    .slice(0, 60) || 'zaya-chat';
  return `${base}-${stamp()}.${ext}`;
};

const sendExport = (res, { name, body, type }) => {
  const buf = Buffer.from(body, 'utf8');
  res.setHeader('Content-Type', `${type}; charset=utf-8`);
  res.setHeader('Content-Length', String(buf.length));
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="zaya-chat-${stamp()}.${name.endsWith('.json') ? 'json' : name.endsWith('.txt') ? 'txt' : 'md'}"; filename*=UTF-8''${encodeURIComponent(name)}`
  );
  res.setHeader('Cache-Control', 'no-store');
  res.end(buf);
};

router.get(
  '/conversations/:id/export',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const conv = await store.getConversation(req.params.id, req.user.id);
    if (!conv) return res.status(404).json({ error: 'not_found' });
    const messages = await store.listMessages(conv.id);
    const format = String(req.query.format || 'md').toLowerCase();

    if (format === 'json') {
      return sendExport(res, {
        name: fileName(conv.title, 'json'),
        body: JSON.stringify({ title: conv.title, createdAt: conv.created_at, messages }, null, 2),
        type: 'application/json',
      });
    }
    if (format === 'txt') {
      return sendExport(res, { name: fileName(conv.title, 'txt'), body: asPlain(conv, messages), type: 'text/plain' });
    }
    return sendExport(res, { name: fileName(conv.title, 'md'), body: asMarkdown(conv, messages), type: 'text/markdown' });
  })
);

/** Every conversation in one file. */
router.get(
  '/export',
  requireAuth,
  wrap(async (req, res) => {
    const store = await getStore();
    const list = await store.listConversations(req.user.id);
    const format = String(req.query.format || 'md').toLowerCase();

    if (format === 'json') {
      const all = [];
      for (const conv of list) {
        all.push({ title: conv.title, createdAt: conv.created_at, messages: await store.listMessages(conv.id) });
      }
      return sendExport(res, {
        name: `zaya-conversations-${stamp()}.json`,
        body: JSON.stringify({ exportedAt: new Date().toISOString(), conversations: all }, null, 2),
        type: 'application/json',
      });
    }

    const parts = [`# محادثات ZAYA AI`, '', `- العدد: ${list.length}`, ''];
    for (const conv of list) {
      parts.push('---', '', asMarkdown(conv, await store.listMessages(conv.id)), '');
    }
    return sendExport(res, {
      name: `zaya-conversations-${stamp()}.md`,
      body: parts.join('\n'),
      type: 'text/markdown',
    });
  })
);

export default router;

