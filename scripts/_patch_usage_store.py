import re

# ============================================================ 1. schema + stores
# ai_events: one row per chat request outcome (no prompt/response text ever).
p = 'server/store/postgres.js'
s = open(p).read()
s = s.replace("""  CREATE INDEX IF NOT EXISTS idx_visits_visitor ON visits(visitor, at DESC);""",
"""  CREATE INDEX IF NOT EXISTS idx_visits_visitor ON visits(visitor, at DESC);

  CREATE TABLE IF NOT EXISTS ai_events (
    id      TEXT PRIMARY KEY,
    at      TEXT NOT NULL,
    kind    TEXT NOT NULL,
    code    TEXT,
    model   TEXT,
    user_id TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_ai_events_at ON ai_events(at DESC);""", 1)

anchor = "    async logVisit(v) {"
methods = """    async logAiEvent(e) {
      await q('INSERT INTO ai_events (id, at, kind, code, model, user_id) VALUES (?, ?, ?, ?, ?, ?)', [
        `aie_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`,
        e.at || nowIso(),
        e.kind,
        e.code || null,
        e.model || null,
        e.userId || null,
      ]);
    },
    async oldestUserMessageSince(userId, sinceIso) {
      const row = await one(
        `SELECT MIN(m.created_at) AS at FROM messages m JOIN conversations c ON c.id = m.conversation_id
          WHERE c.user_id = ? AND m.role = 'user' AND m.created_at::timestamptz >= ?::timestamptz`,
        [userId, sinceIso]
      );
      return row?.at || null;
    },
    async usageStats({ sinceIso }) {
      const one_ = async (sql, params = []) => (await one(sql, params)) || {};
      const reqs = await one_("SELECT COUNT(*) AS n FROM ai_events WHERE at::timestamptz >= ?::timestamptz AND kind = 'ok'", [sinceIso]);
      const errs = await one_("SELECT COUNT(*) AS n FROM ai_events WHERE at::timestamptz >= ?::timestamptz AND kind = 'error'", [sinceIso]);
      const users = await one_(
        "SELECT COUNT(DISTINCT user_id) AS n FROM ai_events WHERE at::timestamptz >= ?::timestamptz AND user_id IS NOT NULL",
        [sinceIso]
      );
      const limitHits = await one_(
        "SELECT COUNT(*) AS n FROM ai_events WHERE at::timestamptz >= ?::timestamptz AND code IN ('daily_limit','conversation_full','conversation_limit','rate_limited','QUOTA_DAY')",
        [sinceIso]
      );
      const codes = await q(
        `SELECT COALESCE(code, 'unknown') AS code, COUNT(*) AS n FROM ai_events
          WHERE at::timestamptz >= ?::timestamptz AND kind = 'error'
          GROUP BY code ORDER BY n DESC LIMIT 8`,
        [sinceIso]
      );
      const models = await q(
        `SELECT COALESCE(model, 'unknown') AS model, COUNT(*) AS n FROM ai_events
          WHERE at::timestamptz >= ?::timestamptz AND kind = 'ok'
          GROUP BY model ORDER BY n DESC LIMIT 8`,
        [sinceIso]
      );
      return {
        requests: Number(reqs.n || 0),
        errors: Number(errs.n || 0),
        activeUsers: Number(users.n || 0),
        limitHits: Number(limitHits.n || 0),
        codes: codes.map((r) => ({ code: r.code, count: Number(r.n) })),
        models: models.map((r) => ({ model: r.model, count: Number(r.n) })),
      };
    },
"""
assert anchor in s
s = s.replace(anchor, methods + anchor, 1)
open(p, 'w').write(s)
print('postgres: events + usage methods')

# ============================================================ sqlite engine
p = 'server/db.js'
s = open(p).read()
s = s.replace("""  CREATE INDEX IF NOT EXISTS idx_visits_visitor ON visits(visitor, at DESC);""",
"""  CREATE INDEX IF NOT EXISTS idx_visits_visitor ON visits(visitor, at DESC);

  CREATE TABLE IF NOT EXISTS ai_events (
    id      TEXT PRIMARY KEY,
    at      TEXT NOT NULL,
    kind    TEXT NOT NULL,
    code    TEXT,
    model   TEXT,
    user_id TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_ai_events_at ON ai_events(at DESC);""", 1)

s += '''
/* ------------------------------------------------------------- ai events */

export function logAiEvent(e) {
  db.prepare('INSERT INTO ai_events (id, at, kind, code, model, user_id) VALUES (?, ?, ?, ?, ?, ?)').run(
    `aie_${crypto.randomBytes(9).toString('base64url')}`,
    e.at || nowIso(),
    e.kind,
    e.code || null,
    e.model || null,
    e.userId || null
  );
}

export function oldestUserMessageSince(userId, sinceIso) {
  const row = db
    .prepare(
      `SELECT MIN(m.created_at) AS at FROM messages m JOIN conversations c ON c.id = m.conversation_id
        WHERE c.user_id = ? AND m.role = 'user' AND m.created_at >= ?`
    )
    .get(userId, sinceIso);
  return row?.at || null;
}

export function usageStats({ sinceIso }) {
  const one = (sql, params = []) => db.prepare(sql).get(...params) || {};
  const reqs = one("SELECT COUNT(*) AS n FROM ai_events WHERE at >= ? AND kind = 'ok'", [sinceIso]);
  const errs = one("SELECT COUNT(*) AS n FROM ai_events WHERE at >= ? AND kind = 'error'", [sinceIso]);
  const users = one('SELECT COUNT(DISTINCT user_id) AS n FROM ai_events WHERE at >= ? AND user_id IS NOT NULL', [
    sinceIso,
  ]);
  const limitHits = one(
    "SELECT COUNT(*) AS n FROM ai_events WHERE at >= ? AND code IN ('daily_limit','conversation_full','conversation_limit','rate_limited','QUOTA_DAY')",
    [sinceIso]
  );
  const codes = db
    .prepare(
      `SELECT COALESCE(code, 'unknown') AS code, COUNT(*) AS n FROM ai_events
        WHERE at >= ? AND kind = 'error' GROUP BY code ORDER BY n DESC LIMIT 8`
    )
    .all(sinceIso);
  const models = db
    .prepare(
      `SELECT COALESCE(model, 'unknown') AS model, COUNT(*) AS n FROM ai_events
        WHERE at >= ? AND kind = 'ok' GROUP BY model ORDER BY n DESC LIMIT 8`
    )
    .all(sinceIso);
  return {
    requests: Number(reqs.n || 0),
    errors: Number(errs.n || 0),
    activeUsers: Number(users.n || 0),
    limitHits: Number(limitHits.n || 0),
    codes: codes.map((r) => ({ code: r.code, count: Number(r.n) })),
    models: models.map((r) => ({ model: r.model, count: Number(r.n) })),
  };
}
'''
open(p, 'w').write(s)
print('sqlite: events + usage methods')

# ============================================================ sqlite store wrapper
p = 'server/store/sqlite.js'
s = open(p).read()
anchor = "    async logVisit(v) {"
s = s.replace(anchor, """    async logAiEvent(e) {
      db.logAiEvent(e);
    },
    async oldestUserMessageSince(userId, sinceIso) {
      return db.oldestUserMessageSince(userId, sinceIso);
    },
    async usageStats(opts) {
      return db.usageStats(opts);
    },
""" + anchor, 1)
open(p, 'w').write(s)
print('sqlite store wrapper ok')
