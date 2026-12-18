/**
 * Chat streaming endpoint.
 *
 * The browser POSTs here and reads a server-sent-event stream. Provider keys
 * live in this process only. Message content is never logged: failures log a
 * short code and HTTP status, nothing else.
 */
import express from 'express';
import { requireAuth } from '../auth.js';
import { getStore } from '../store/index.js';
import { resolveProvider, providerStatus } from '../providers/index.js';

const router = express.Router();
const provider = resolveProvider();

const DEFAULT_SYSTEM = [
  'You are ZAYA AI, a helpful, precise general-purpose assistant.',
  'LANGUAGE RULE (highest priority): always reply in the language of the user\'s most recent message.',
  'If that message is in English, reply in English. If it is in Arabic, reply in Arabic.',
  'Never switch to another language unless the user explicitly asks you to, and never mirror a previous reply\'s language over the current message.',
  'Be concise and concrete. Use Markdown: short paragraphs, lists, and fenced code blocks with a language tag for code.',
  'If you are unsure, say so instead of inventing facts.',
].join(' ');

const MAX_INPUT = 8000;
const HISTORY_LIMIT = 24;
const MAX_REQUESTS_PER_MINUTE = 20;

const buckets = new Map();
function rateLimited(userId) {
  const now = Date.now();
  const hits = (buckets.get(userId) || []).filter((t) => now - t < 60_000);
  hits.push(now);
  buckets.set(userId, hits);
  return hits.length > MAX_REQUESTS_PER_MINUTE;
}

function sse(res, payload) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

const titleFrom = (text) => {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > 60 ? `${clean.slice(0, 57)}...` : clean || 'New chat';
};

/**
 * "Heavy" questions may use the stronger (20/day) model.
 * Deliberately conservative: long prompts, code, or explicit deep-analysis asks.
 */
const HEAVY_RE =
  /(اشرح بالتفصيل|قارن|حلل|خطة كاملة|معمارية|أثبت|explain in depth|compare|analy[sz]e|architecture|prove|deep dive|step by step plan)/i;
function isHeavy(text) {
  const value = String(text || '');
  if (value.length > 900) return true;
  if (value.includes('```')) return true;
  return HEAVY_RE.test(value);
}

async function pickModel(store, userText) {
  const esc = provider.escalation;
  if (!esc?.enabled) return null;
  if (!isHeavy(userText)) return null;
  if ((await store.peekDailyCounter('escalate')) >= esc.dailyLimit) return null;
  await store.bumpDailyCounter('escalate');
  return esc.model;
}

router.get('/config', (_req, res) => {
  res.json({
    provider: providerStatus(provider),
    limits: { maxInput: MAX_INPUT },
    privacy: { notice: 'free-tier-gemini', storage: 'server-local' },
  });
});

router.post('/chat', requireAuth, async (req, res) => {
  const { conversationId, content, regenerate } = req.body || {};

  if (rateLimited(req.user.id)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Too many requests, slow down a little.' });
  }

  try {
    const store = await getStore();

    /* ---------------------------------------------------- 1. validate */
    let conv = null;
    let userText = '';
    let lastAssistant = null;

    if (regenerate) {
      if (!conversationId) return res.status(400).json({ error: 'validation', message: 'conversationId required' });
      conv = await store.getConversation(conversationId, req.user.id);
      if (!conv) return res.status(404).json({ error: 'not_found' });

      lastAssistant = await store.lastAssistantMessage(conv.id);
      if (!lastAssistant) return res.status(400).json({ error: 'nothing_to_regenerate' });

      const before = (await store.listMessages(conv.id)).filter((m) => m.seq < lastAssistant.seq);
      const lastUser = [...before].reverse().find((m) => m.role === 'user');
      if (!lastUser) return res.status(400).json({ error: 'nothing_to_regenerate' });
      userText = lastUser.content;
    } else {
      userText = String(content || '').trim();
      if (!userText) return res.status(400).json({ error: 'validation', message: 'Message is empty' });
      if (userText.length > MAX_INPUT) {
        return res.status(400).json({ error: 'validation', message: `Message is too long (max ${MAX_INPUT})` });
      }
      if (conversationId) {
        conv = await store.getConversation(conversationId, req.user.id);
        if (!conv) return res.status(404).json({ error: 'not_found' });
      }
    }

    /* ------------------------------------------------- 2. open the stream */
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    /* ------------------------------------------------------- 3. persist */
    if (regenerate) {
      await store.deleteMessagesFrom(conv.id, lastAssistant.seq);
    } else {
      if (!conv) conv = await store.createConversation(req.user.id, titleFrom(userText));
      const userMsg = await store.addMessage(conv.id, { role: 'user', content: userText });
      const all = await store.listMessages(conv.id);
      if (all.filter((m) => m.role === 'user').length === 1) {
        await store.renameConversation(conv.id, req.user.id, titleFrom(userText));
        conv = await store.getConversation(conv.id, req.user.id);
      }
      sse(res, { type: 'user', message: { id: userMsg.id, role: 'user', content: userText } });
    }

    const history = (await store.listMessages(conv.id))
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim() && m.status !== 'error')
      .slice(-HISTORY_LIMIT)
      .map((m) => ({ role: m.role, content: m.content }));

    const assistantRow = await store.addMessage(conv.id, {
      role: 'assistant',
      content: '',
      status: 'streaming',
      provider: provider.name,
      model: provider.model,
    });

    sse(res, {
      type: 'start',
      conversation: { id: conv.id, title: conv.title },
      message: { id: assistantRow.id, role: 'assistant', content: '' },
      provider: providerStatus(provider),
    });

    const controller = new AbortController();
    let aborted = false;
    const onClose = () => {
      if (!res.writableEnded) {
        aborted = true;
        controller.abort();
      }
    };
    res.on('close', onClose);

    const messages = [{ role: 'system', content: req.user.system_prompt?.trim() || DEFAULT_SYSTEM }, ...history];
    const modelOverride = await pickModel(store, userText);
    let text = '';

    /* -------------------------------------------------------- 4. stream */
    try {
      const result = await provider.stream({
        messages,
        signal: controller.signal,
        model: modelOverride || undefined,
        onDelta: (piece) => {
          text += piece;
          sse(res, { type: 'delta', text: piece });
        },
      });
      if (result?.text && result.text.length > text.length) text = result.text;
      await store.updateMessage(assistantRow.id, { content: text, status: 'complete' });
      await store.touchConversation(conv.id);
      sse(res, {
        type: 'done',
        message: { id: assistantRow.id, content: text, status: 'complete' },
        model: modelOverride || provider.model,
      });
    } catch (err) {
      if (aborted || err?.name === 'AbortError') {
        await store.updateMessage(assistantRow.id, { content: text, status: 'stopped' });
        await store.touchConversation(conv.id);
      } else {
        const code = err?.code || 'PROVIDER';
        // Never log prompt/response text: code and status only.
        console.error(`[zaya] chat failed code=${code} status=${err?.status || '-'} provider=${provider.name}`);
        await store.updateMessage(assistantRow.id, { content: text, status: 'error' });
        sse(res, { type: 'error', code });
      }
    } finally {
      res.off('close', onClose);
      if (!res.writableEnded) res.end();
    }
  } catch (err) {
    console.error(`[zaya] chat request failed code=${err?.code || 'SERVER'}`);
    if (!res.headersSent) res.status(500).json({ error: 'server_error' });
    else if (!res.writableEnded) res.end();
  }
});

export default router;
