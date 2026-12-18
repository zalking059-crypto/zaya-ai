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
import { dailyResetInfo, isDailyQuota } from '../quota.js';
import { generateImage, imageConfig } from '../providers/images.js';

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
// Context and storage caps. They keep one account from growing a conversation
// or a context window without bound as the app scales.
const HISTORY_LIMIT = Number(process.env.MAX_CONTEXT_MESSAGES || 24);
const MAX_MESSAGES_PER_CONVERSATION = Number(process.env.MAX_MESSAGES_PER_CONVERSATION || 400);
const MAX_CONVERSATIONS_PER_USER = Number(process.env.MAX_CONVERSATIONS_PER_USER || 200);
const MAX_DAILY_MESSAGES = Number(process.env.MAX_DAILY_MESSAGES || 300);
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

/** Site settings change rarely; a 5s cache keeps chat latency untouched. */
let settingsCache = { value: null, at: 0 };
export function clearSettingsCache() {
  settingsCache = { value: null, at: 0 };
}

async function siteSettings(store) {
  if (settingsCache.value && Date.now() - settingsCache.at < 5000) return settingsCache.value;
  const value = await store.getSettings();
  settingsCache = { value, at: Date.now() };
  return value;
}

function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

router.get(
  '/config',
  wrap(async (_req, res) => {
    let settings = {};
    try {
      settings = await siteSettings(await getStore());
    } catch {}
    res.json({
      provider: providerStatus(provider),
      limits: { maxInput: MAX_INPUT },
      privacy: { notice: 'free-tier-gemini', storage: 'server-local' },
      site: {
        name: settings.site_name || 'ZAYA AI',
        registrationOpen: settings.registration_open !== 'false',
      },
    });
  })
);

/**
 * Retry a busy provider a couple of times before giving up, but only while no
 * text has reached the user (retrying after the first token would duplicate it).
 */
async function streamWithRetry(ctx, attempts = 3) {
  let lastError = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let emitted = false;
    try {
      return await provider.stream({
        ...ctx,
        onDelta: (piece) => {
          emitted = true;
          ctx.onDelta(piece);
        },
      });
    } catch (err) {
      lastError = err;
      // A daily quota will not free up in two seconds: only a per-minute burst is worth retrying.
      const busy = err?.code === 'RATE_LIMIT' && !isDailyQuota(err);
      const worthRetrying = busy && !emitted && !ctx.signal?.aborted && attempt < attempts;
      if (!worthRetrying) throw err;
      const wait = Math.min(Math.max(err.retryDelayMs || 1200, 500), 6000);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  throw lastError;
}

/**
 * Turn a provider error into what the browser shows.
 * A daily quota exhaustion gets a reset time; everything else gets a code the
 * UI already has friendly copy for. No provider text ever reaches the user.
 */
function describeFailure(err) {
  const code = err?.code || 'PROVIDER';
  const daily = code === 'QUOTA_DAY' || (code === 'RATE_LIMIT' && isDailyQuota(err));
  if (daily) {
    const { resetAt, cairoTime } = dailyResetInfo();
    return { code: 'QUOTA_DAY', resetAt, cairoTime };
  }
  if (code === 'RATE_LIMIT') return { code: 'RATE_LIMIT', retryAfterMs: err?.retryDelayMs || 20_000 };
  return { code };
}

/* ------------------------------------------------------------ image mode */

/** Explicit asks only: the text chat must not be turned into images by accident. */
const IMAGE_PREFIX_RE =
  /^\s*(?:\/image|ارسم(?:\s+لي)?|ارسملي|صم[ّ]?م|اعمل(?:\s+لي)?\s+صورة|ول[ّ]?د\s+صورة|تخيّل|تخيل|generate\s+an?\s+image(?:\s+of)?|create\s+an?\s+image(?:\s+of)?|draw(?:\s+me)?|paint|make\s+an?\s+image(?:\s+of)?)\s*[:\-–]?\s*/i;

function wantsImage(body, text) {
  if (body?.intent === 'image') return true;
  if (!text || text.length > 600) return false;
  return IMAGE_PREFIX_RE.test(text);
}

function imagePromptFrom(text) {
  const cleaned = String(text || '').replace(IMAGE_PREFIX_RE, '').trim();
  return (cleaned || String(text || '').trim()).slice(0, 500);
}

/**
 * Image request: one image per request, stored in the database (not a provider
 * link), streamed back as markdown so it renders inside the conversation.
 */
async function handleImageRequest({ req, res, store, conv, userText }) {
  const cfg = imageConfig();
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const used = await store.countImagesSince(req.user.id, since);
  if (used >= cfg.dailyLimit) {
    return res.status(429).json({
      error: 'image_daily_limit',
      message: `Daily image limit reached (${cfg.dailyLimit}). It resets within 24 hours.`,
      limit: cfg.dailyLimit,
    });
  }

  const prompt = imagePromptFrom(userText);
  if (!prompt) return res.status(400).json({ error: 'validation', message: 'Describe the image you want.' });

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  if (!conv) conv = await store.createConversation(req.user.id, titleFrom(userText));
  const userMsg = await store.addMessage(conv.id, { role: 'user', content: userText });
  const all = await store.listMessages(conv.id);
  if (all.filter((m) => m.role === 'user').length === 1) {
    await store.renameConversation(conv.id, req.user.id, titleFrom(userText));
    conv = await store.getConversation(conv.id, req.user.id);
  }
  sse(res, { type: 'user', message: { id: userMsg.id, role: 'user', content: userText } });

  const assistantRow = await store.addMessage(conv.id, {
    role: 'assistant',
    content: '',
    status: 'streaming',
    provider: 'pollinations',
    model: cfg.model,
  });
  sse(res, {
    type: 'start',
    conversation: { id: conv.id, title: conv.title },
    message: { id: assistantRow.id, role: 'assistant', content: '' },
    provider: providerStatus(provider),
    image: { enabled: true, model: cfg.model, dailyLimit: cfg.dailyLimit },
  });

  try {
    const image = await generateImage(prompt, { size: cfg.maxSide });
    const saved = await store.addImage({
      userId: req.user.id,
      conversationId: conv.id,
      messageId: assistantRow.id,
      prompt,
      mime: image.mime,
      width: image.width,
      height: image.height,
      buffer: image.buffer,
    });
    const alt = prompt.replace(/[[\]]/g, ' ').slice(0, 120);
    const markdown = `![${alt}](/api/images/${saved.id})`;
    await store.updateMessage(assistantRow.id, { content: markdown, status: 'complete' });
    await store.touchConversation(conv.id);
    sse(res, { type: 'delta', text: markdown });
    sse(res, {
      type: 'done',
      message: { id: assistantRow.id, content: markdown, status: 'complete' },
      model: cfg.model,
    });
  } catch (err) {
    if (!res.writableEnded && !res.destroyed) {
      const code = err?.code === 'IMAGE_FAILED' ? 'IMAGE_FAILED' : 'IMAGE_BUSY';
      console.error(`[zaya] image failed code=${code} status=${err?.status || '-'}`);
      await store.updateMessage(assistantRow.id, { content: '', status: 'error' });
      sse(res, { type: 'error', code });
    }
  } finally {
    if (!res.writableEnded) res.end();
  }
}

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

    /* ------------------------------------------------ 1a. image mode */
    if (!regenerate && wantsImage(req.body, userText)) {
      return await handleImageRequest({ req, res, store, conv, userText });
    }

    /* -------------------------------------------------- 1b. caps */
    if (!regenerate) {
      const since = new Date(Date.now() - 86_400_000).toISOString();
      if ((await store.countUserMessagesSince(req.user.id, since)) >= MAX_DAILY_MESSAGES) {
        return res.status(429).json({
          error: 'daily_limit',
          message: `Daily message limit reached (${MAX_DAILY_MESSAGES}). It resets within 24 hours.`,
        });
      }
      if (conv && (await store.countMessages(conv.id)) >= MAX_MESSAGES_PER_CONVERSATION) {
        return res.status(400).json({
          error: 'conversation_full',
          message: 'This conversation reached its message limit. Start a new chat to keep going.',
        });
      }
      if (!conv && (await store.countConversations(req.user.id)) >= MAX_CONVERSATIONS_PER_USER) {
        return res.status(400).json({
          error: 'conversation_limit',
          message: 'Conversation limit reached. Delete an old chat to start a new one.',
        });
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

    const settings = await siteSettings(store);
    const systemPrompt =
      req.user.system_prompt?.trim() || settings.default_system_prompt?.trim() || DEFAULT_SYSTEM;
    const messages = [{ role: 'system', content: systemPrompt }, ...history];
    const modelOverride = (await pickModel(store, userText)) || settings.default_model?.trim() || null;
    let text = '';

    /* -------------------------------------------------------- 4. stream */
    try {
      const result = await streamWithRetry({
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
        const failure = describeFailure(err);
        // Never log prompt/response text: code and status only.
        console.error(
          `[zaya] chat failed code=${failure.code} status=${err?.status || '-'} provider=${provider.name}`
        );
        await store.updateMessage(assistantRow.id, { content: text, status: 'error' });
        sse(res, { type: 'error', ...failure });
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
