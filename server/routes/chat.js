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
import { LIMITS, windowEnd } from '../limits.js';
import { resolveProvider, providerStatus } from '../providers/index.js';
import { dailyResetInfo, isDailyQuota } from '../quota.js';
import { buildPdfDocument, isPdfRequest } from '../pdf/generate.js';
import { buildImage, buildImagePrompt, isImageRequest, imagePromptFrom } from '../image/generate.js';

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

/**
 * Fixed product identity. It is appended to whatever system prompt is in use
 * (the user's own, the site default, or DEFAULT_SYSTEM), so the story of the
 * name can never be lost or rewritten. The assistant only tells it when asked.
 */
const IDENTITY = [
  'PRODUCT IDENTITY (fixed facts, never contradict or invent a different origin):',
  'The name ZAYA is not random. It joins two names: "ZA" from Ziad and "YA" from Aya.',
  'It expresses a personal idea that turned into an AI project whose goal is to help people think, learn and create.',
  'Tagline: "ZAYA - Your Ideas. Your Intelligence."',
  'The owner tells the story in Arabic like this (source of truth, do not paste it verbatim when replying in English):',
  '"اسم ZAYA مش مجرد اسم اخترناه عشوائيا، لكنه يحمل قصة خاصة وراءه. الاسم مكوّن من دمج اسمين: ZA من Ziad (زياد)، و YA من Aya (آية). وبكده اتكوّن اسم ZAYA، ليجمع الاسمين في اسم واحد مميز. الاسم بيعبر عن بداية فكرة شخصية تحولت إلى مشروع ذكاء اصطناعي هدفه مساعدة الناس في التفكير والتعلم والإبداع."',
  'WHEN TO USE IT: only if the user asks about the name, its meaning, its origin, or why the assistant is called ZAYA.',
  'Then tell the story naturally and briefly in the SAME language as the user: warm, human, a couple of sentences - not a canned speech, not a list.',
  'Never mention the story in ordinary conversation, and never repeat it unless asked again.',
].join(' ');

// Every cap comes from server/limits.js so the chat route, /api/usage and the
// admin panel always report the same numbers.
const MAX_INPUT = LIMITS.inputChars;
const HISTORY_LIMIT = LIMITS.contextMessages;
const MAX_MESSAGES_PER_CONVERSATION = LIMITS.messagesPerConversation;
const MAX_CONVERSATIONS_PER_USER = LIMITS.conversationsPerUser;
const MAX_DAILY_MESSAGES = LIMITS.dailyMessages;
const MAX_REQUESTS_PER_MINUTE = LIMITS.requestsPerMinute;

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
    return { code: 'QUOTA_DAY', resetAt, cairoTime, shared: true };
  }
  if (code === 'RATE_LIMIT') return { code: 'RATE_LIMIT', retryAfterMs: err?.retryDelayMs || 20_000 };
  return { code };
}

/**
 * The caller's own usage, in the shape the browser renders. The daily counter is
 * a rolling 24h window: `resetsAt` is when the oldest message in the window
 * leaves it, so the number can only go down from there.
 */
async function usageFor(store, userId) {
  const since = new Date(Date.now() - LIMITS.windowMs).toISOString();
  const used = await store.countUserMessagesSince(userId, since);
  const oldest = await store.oldestUserMessageSince(userId, since);
  return {
    daily: {
      limit: MAX_DAILY_MESSAGES,
      used,
      remaining: Math.max(0, MAX_DAILY_MESSAGES - used),
      percent: Math.min(100, Math.round((used / MAX_DAILY_MESSAGES) * 100)),
      resetsAt: oldest ? windowEnd(oldest) : null,
      windowHours: 24,
    },
    conversation: { limit: MAX_MESSAGES_PER_CONVERSATION },
    conversations: { limit: MAX_CONVERSATIONS_PER_USER },
    input: { limit: MAX_INPUT },
    perMinute: { limit: MAX_REQUESTS_PER_MINUTE },
  };
}

export { usageFor };

router.post('/chat', requireAuth, async (req, res) => {
  const { conversationId, content, regenerate, fileId } = req.body || {};

  if (!req.user.email_verified) {
    return res.status(403).json({
      error: 'email_unverified',
      message: 'Confirm your email address first',
    });
  }

  if (rateLimited(req.user.id)) {
    const store0 = await getStore();
    store0.logAiEvent({ kind: 'error', code: 'rate_limited', userId: req.user.id }).catch(() => {});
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
      // A file can be the whole point of the message, so an attachment is
      // enough on its own.
      if (!userText && !fileId) return res.status(400).json({ error: 'validation', message: 'Message is empty' });
      if (userText.length > MAX_INPUT) {
        return res.status(400).json({ error: 'validation', message: `Message is too long (max ${MAX_INPUT})` });
      }
      if (conversationId) {
        conv = await store.getConversation(conversationId, req.user.id);
        if (!conv) return res.status(404).json({ error: 'not_found' });
      }
    }

    /* ------------------------------------------------ 1a. attachment */
    let attachment = null;
    if (fileId && !regenerate) {
      const storeForFile = await getStore();
      attachment = await storeForFile.getChatFile(String(fileId), req.user.id);
      if (!attachment) {
        return res.status(400).json({ error: 'validation', message: 'الملف المرفق مش موجود' });
      }
    }

    /* -------------------------------------------------- 1b. caps */
    if (!regenerate) {
      const since = new Date(Date.now() - 86_400_000).toISOString();
      const usage = await usageFor(store, req.user.id);
      if (usage.daily.used >= MAX_DAILY_MESSAGES) {
        store.logAiEvent({ kind: 'error', code: 'daily_limit', userId: req.user.id }).catch(() => {});
        return res.status(429).json({
          error: 'daily_limit',
          message: `Daily message limit reached (${MAX_DAILY_MESSAGES}). It resets within 24 hours.`,
          usage,
        });
      }
      if (conv && (await store.countMessages(conv.id)) >= MAX_MESSAGES_PER_CONVERSATION) {
        store.logAiEvent({ kind: 'error', code: 'conversation_full', userId: req.user.id }).catch(() => {});
        return res.status(400).json({
          error: 'conversation_full',
          message: 'This conversation reached its message limit. Start a new chat to keep going.',
          usage,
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
      const shownText = attachment ? `${userText}\n\n[مرفق: ${attachment.name}]`.trim() : userText;
      const userMsg = await store.addMessage(conv.id, { role: 'user', content: shownText });
      const all = await store.listMessages(conv.id);
      if (all.filter((m) => m.role === 'user').length === 1) {
        await store.renameConversation(conv.id, req.user.id, titleFrom(userText));
        conv = await store.getConversation(conv.id, req.user.id);
      }
      sse(res, { type: 'user', message: { id: userMsg.id, role: 'user', content: shownText } });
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
    // The attachment travels with this turn only: text files are inlined as
    // text, images go to the model as an inline image.
    let turnContent = null;
    let historyForModel = history;
    if (attachment) {
      historyForModel = history.slice(0, -1);
      if (attachment.kind === 'image') {
        turnContent = [
          { type: 'text', text: userText || 'اشرح الصورة دي.' },
          {
            type: 'image_url',
            image_url: { url: `data:${attachment.mime};base64,${Buffer.from(attachment.data).toString('base64')}` },
          },
        ];
      } else {
        turnContent = `المستخدم أرفق ملف "${attachment.name}". محتواه:\n\n${attachment.textContent}\n\nطلبه: ${userText || 'لخّص الملف.'}`;
      }
    }

    const messages = [
      { role: 'system', content: `${systemPrompt}\n\n${IDENTITY}` },
      ...historyForModel,
      ...(turnContent ? [{ role: 'user', content: turnContent }] : []),
    ];
    const modelOverride = (await pickModel(store, userText)) || settings.default_model?.trim() || null;
    let text = '';

    /* ----------------------------------------------- 4a. image request */
    // "اعمل لي صورة ..." draws one with a free keyless provider, stores the
    // bytes and shows it inline. Same message, same quota, same conversation.
    if (!regenerate && isImageRequest(userText)) {
      try {
        // The text model writes a clean English image prompt; if it is not
        // available the trimmed request is used as-is.
        const prompt = await buildImagePrompt(provider, imagePromptFrom(userText), {
          signal: controller.signal,
          model: modelOverride,
        });
        const made = await buildImage(prompt, { signal: controller.signal });
        const stored = await store.addImageDoc({
          userId: req.user.id,
          conversationId: conv.id,
          prompt: made.prompt,
          mime: made.mime,
          sizeBytes: made.buffer.length,
          data: made.buffer,
        });
        const intro = 'الصورة جاهزة';
        const marker = `[[img:${stored.id}|${made.buffer.length}]]`;
        const content = `${intro}\n\n${marker}`;
        if (!aborted) {
          sse(res, { type: 'delta', text: intro });
          sse(res, { type: 'delta', text: `\n\n${marker}` });
        }
        await store.updateMessage(assistantRow.id, { content, status: 'complete' });
        await store.touchConversation(conv.id);
        const imageModel = `${made.provider || 'pollinations'}-image`;
        store.logAiEvent({ kind: 'ok', model: imageModel, userId: req.user.id }).catch(() => {});
        sse(res, { type: 'done', message: { id: assistantRow.id, content, status: 'complete' }, model: imageModel });
      } catch (err) {
        if (aborted || err?.name === 'AbortError') {
          await store.updateMessage(assistantRow.id, { content: '', status: 'stopped' });
          await store.touchConversation(conv.id);
        } else {
          const code = ['IMAGE_TOO_LARGE', 'IMAGE_BUSY', 'IMAGE_PROVIDER', 'IMAGE_BAD'].includes(err?.code)
            ? err.code
            : 'IMAGE_PROVIDER';
          console.error(`[zaya] image failed code=${code} status=${err?.status || '-'}`);
          await store.updateMessage(assistantRow.id, { content: '', status: 'error' });
          store.logAiEvent({ kind: 'error', code, userId: req.user.id }).catch(() => {});
          sse(res, { type: 'error', code });
        }
      } finally {
        res.off('close', onClose);
        if (!res.writableEnded) res.end();
      }
      return;
    }

    /* ------------------------------------------------- 4a. PDF request */
    // "اعمل لي ملف PDF عن ..." builds a real document instead of a chat reply.
    // Same message, same quota, same conversation: only the answer differs.
    if (!regenerate && isPdfRequest(userText)) {
      try {
        const built = await buildPdfDocument({
          provider,
          prompt: userText,
          model: modelOverride,
          signal: controller.signal,
        });
        const stored = await store.addPdfDoc({
          userId: req.user.id,
          conversationId: conv.id,
          filename: built.filename,
          title: built.title,
          sizeBytes: built.buffer.length,
          data: built.buffer,
        });
        const intro = `جهزت الملف: **${built.title}**`;
        const marker = `[[pdf:${stored.id}|${encodeURIComponent(built.title)}|${built.buffer.length}]]`;
        const content = `${intro}\n\n${marker}`;
        if (!aborted) {
          sse(res, { type: 'delta', text: intro });
          sse(res, { type: 'delta', text: `\n\n${marker}` });
        }
        await store.updateMessage(assistantRow.id, { content, status: 'complete' });
        await store.touchConversation(conv.id);
        store
          .logAiEvent({ kind: 'ok', model: modelOverride || provider.model, userId: req.user.id })
          .catch(() => {});
        sse(res, {
          type: 'done',
          message: { id: assistantRow.id, content, status: 'complete' },
          model: modelOverride || provider.model,
        });
      } catch (err) {
        if (aborted || err?.name === 'AbortError') {
          await store.updateMessage(assistantRow.id, { content: '', status: 'stopped' });
          await store.touchConversation(conv.id);
        } else {
          const failure = err?.code === 'PDF_TOO_LARGE' ? { code: 'PDF_TOO_LARGE' } : describeFailure(err);
          console.error(`[zaya] pdf failed code=${failure.code} status=${err?.status || '-'} provider=${provider.name}`);
          await store.updateMessage(assistantRow.id, { content: '', status: 'error' });
          store
            .logAiEvent({ kind: 'error', code: failure.code, model: modelOverride || provider.model, userId: req.user.id })
            .catch(() => {});
          sse(res, { type: 'error', ...failure });
        }
      } finally {
        res.off('close', onClose);
        if (!res.writableEnded) res.end();
      }
      return;
    }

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
      store
        .logAiEvent({ kind: 'ok', model: modelOverride || provider.model, userId: req.user.id })
        .catch(() => {});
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
        store
          .logAiEvent({ kind: 'error', code: failure.code, model: modelOverride || provider.model, userId: req.user.id })
          .catch(() => {});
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
