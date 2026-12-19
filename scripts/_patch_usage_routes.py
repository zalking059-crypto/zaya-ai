# ---------- /api/usage : the caller's own remaining budget
p = 'server/routes/auth.js'
s = open(p).read()
s = s.replace("import { logAccessEvent } from '../visits.js';",
              "import { logAccessEvent } from '../visits.js';\nimport { usageFor } from './chat.js';", 1)

anchor = "router.get('/auth/me', (req, res) => {"
route = """/**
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

"""
assert anchor in s
s = s.replace(anchor, route + anchor, 1)
open(p, 'w').write(s)
print('usage route added')

# ---------- admin: developer usage panel data
p = 'server/routes/admin.js'
s = open(p).read()
anchor = "router.use('/api/admin', api);"
route = """api.get(
  '/usage',
  wrap(async (req, res) => {
    const store = await getStore();
    const hours = Math.min(168, Math.max(1, Number(req.query.hours) || 24));
    const sinceIso = new Date(Date.now() - hours * 3_600_000).toISOString();
    const [usage, stats, settings] = await Promise.all([
      store.usageStats({ sinceIso }),
      store.adminStats(),
      store.getSettings(),
    ]);
    const todayUsers = await store.usageStats({
      sinceIso: new Date(Date.now() - 86_400_000).toISOString(),
    });
    res.json({
      windowHours: hours,
      usage,
      today: todayUsers,
      totals: {
        messages: stats.messages,
        messagesToday: stats.messagesToday,
        users: stats.users,
        activeUsersWeek: stats.activeUsersWeek,
        conversations: stats.conversations,
      },
      limits: {
        dailyMessages: Number(process.env.MAX_DAILY_MESSAGES || 300),
        messagesPerConversation: Number(process.env.MAX_MESSAGES_PER_CONVERSATION || 400),
        conversationsPerUser: Number(process.env.MAX_CONVERSATIONS_PER_USER || 200),
        inputChars: Number(process.env.MAX_INPUT_CHARS || 8000),
        requestsPerMinute: Number(process.env.MAX_REQUESTS_PER_MINUTE || 20),
      },
      model: settings.default_model || null,
    });
  })
);

"""
assert anchor in s
s = s.replace(anchor, route + anchor, 1)
open(p, 'w').write(s)
print('admin usage route added')
