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

export default router;
