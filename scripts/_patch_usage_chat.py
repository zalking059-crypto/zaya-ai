import re

# ============================================================ chat.js: use shared limits + log events
p = 'server/routes/chat.js'
s = open(p).read()

s = s.replace("import { getStore } from '../store/index.js';",
              "import { getStore } from '../store/index.js';\nimport { LIMITS, windowEnd } from '../limits.js';", 1)

old = """const MAX_INPUT = 8000;
// Context and storage caps. They keep one account from growing a conversation
// or a context window without bound as the app scales.
const HISTORY_LIMIT = Number(process.env.MAX_CONTEXT_MESSAGES || 24);
const MAX_MESSAGES_PER_CONVERSATION = Number(process.env.MAX_MESSAGES_PER_CONVERSATION || 400);
const MAX_CONVERSATIONS_PER_USER = Number(process.env.MAX_CONVERSATIONS_PER_USER || 200);
const MAX_DAILY_MESSAGES = Number(process.env.MAX_DAILY_MESSAGES || 300);
const MAX_REQUESTS_PER_MINUTE = 20;"""
new = """// Every cap comes from server/limits.js so the chat route, /api/usage and the
// admin panel always report the same numbers.
const MAX_INPUT = LIMITS.inputChars;
const HISTORY_LIMIT = LIMITS.contextMessages;
const MAX_MESSAGES_PER_CONVERSATION = LIMITS.messagesPerConversation;
const MAX_CONVERSATIONS_PER_USER = LIMITS.conversationsPerUser;
const MAX_DAILY_MESSAGES = LIMITS.dailyMessages;
const MAX_REQUESTS_PER_MINUTE = LIMITS.requestsPerMinute;"""
assert old in s
s = s.replace(old, new, 1)

# helper: build the usage payload for one user
anchor = "router.post('/chat', requireAuth, async (req, res) => {"
helper = """/**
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

"""
assert anchor in s
s = s.replace(anchor, helper + anchor, 1)

# rate limited (per minute) -> also log
old = """  if (rateLimited(req.user.id)) {
    return res.status(429).json({ error: 'rate_limited', message: 'Too many requests, slow down a little.' });
  }"""
new = """  if (rateLimited(req.user.id)) {
    const store0 = await getStore();
    store0.logAiEvent({ kind: 'error', code: 'rate_limited', userId: req.user.id }).catch(() => {});
    return res.status(429).json({ error: 'rate_limited', message: 'Too many requests, slow down a little.' });
  }"""
assert old in s
s = s.replace(old, new, 1)

# daily limit + conversation caps: log and return usage
old = """      if ((await store.countUserMessagesSince(req.user.id, since)) >= MAX_DAILY_MESSAGES) {
        return res.status(429).json({
          error: 'daily_limit',
          message: `Daily message limit reached (${MAX_DAILY_MESSAGES}). It resets within 24 hours.`,
        });
      }"""
new = """      const usage = await usageFor(store, req.user.id);
      if (usage.daily.used >= MAX_DAILY_MESSAGES) {
        store.logAiEvent({ kind: 'error', code: 'daily_limit', userId: req.user.id }).catch(() => {});
        return res.status(429).json({
          error: 'daily_limit',
          message: `Daily message limit reached (${MAX_DAILY_MESSAGES}). It resets within 24 hours.`,
          usage,
        });
      }"""
assert old in s
s = s.replace(old, new, 1)

old = """      if (conv && (await store.countMessages(conv.id)) >= MAX_MESSAGES_PER_CONVERSATION) {
        return res.status(400).json({
          error: 'conversation_full',
          message: 'This conversation reached its message limit. Start a new chat to keep going.',
        });
      }"""
new = """      if (conv && (await store.countMessages(conv.id)) >= MAX_MESSAGES_PER_CONVERSATION) {
        store.logAiEvent({ kind: 'error', code: 'conversation_full', userId: req.user.id }).catch(() => {});
        return res.status(400).json({
          error: 'conversation_full',
          message: 'This conversation reached its message limit. Start a new chat to keep going.',
          usage,
        });
      }"""
assert old in s
s = s.replace(old, new, 1)

# success + provider failure events
old = """      await store.updateMessage(assistantRow.id, { content: text, status: 'complete' });
      await store.touchConversation(conv.id);"""
new = """      await store.updateMessage(assistantRow.id, { content: text, status: 'complete' });
      await store.touchConversation(conv.id);
      store
        .logAiEvent({ kind: 'ok', model: modelOverride || provider.model, userId: req.user.id })
        .catch(() => {});"""
assert old in s
s = s.replace(old, new, 1)

old = """        await store.updateMessage(assistantRow.id, { content: text, status: 'error' });
        sse(res, { type: 'error', ...failure });"""
new = """        await store.updateMessage(assistantRow.id, { content: text, status: 'error' });
        store
          .logAiEvent({ kind: 'error', code: failure.code, model: modelOverride || provider.model, userId: req.user.id })
          .catch(() => {});
        sse(res, { type: 'error', ...failure });"""
assert old in s
s = s.replace(old, new, 1)

# the QUOTA_DAY payload should say it is the site's shared quota
old = """    return { code: 'QUOTA_DAY', resetAt, cairoTime };"""
new = """    return { code: 'QUOTA_DAY', resetAt, cairoTime, shared: true };"""
assert old in s
s = s.replace(old, new, 1)

open(p, 'w').write(s)
print('chat.js patched')
