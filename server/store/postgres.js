/**
 * Postgres engine (pg). Used whenever DATABASE_URL is set - for example a
 * Neon database created from the Vercel dashboard.
 *
 * Identical schema and semantics to the SQLite engine. Queries are written with
 * `?` placeholders and translated to `$1..$n` here, so both engines share one
 * SQL dialect in the codebase.
 */
import pg from 'pg';

const toPg = (sql) => {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
};

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    lang          TEXT NOT NULL DEFAULT 'ar',
    theme         TEXT NOT NULL DEFAULT 'dark',
    system_prompt TEXT,
    privacy_ack   INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id              TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role            TEXT NOT NULL,
    content         TEXT NOT NULL DEFAULT '',
    status          TEXT NOT NULL DEFAULT 'complete',
    provider        TEXT,
    model           TEXT,
    seq             INTEGER NOT NULL,
    created_at      TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS usage_counters (
    day   TEXT NOT NULL,
    key   TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, key)
  );

  CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, seq);
  CREATE INDEX IF NOT EXISTS idx_conv_user ON conversations(user_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
`;

const nowIso = () => new Date().toISOString();

/**
 * @param {string} connectionString  Postgres URL (DATABASE_URL)
 * @param {{client?: {query: Function}}} [options]  Optional injected client
 *        (used by tests with PGlite); defaults to a real pg Pool.
 */
export function createPostgresStore(connectionString, options = {}) {
  const pool =
    options.client ||
    new pg.Pool({
      connectionString,
      ssl: /localhost|127\.0\.0\.1/.test(connectionString) ? false : { rejectUnauthorized: false },
      max: 5,
    });

  const q = async (sql, params = []) => {
    const res = await pool.query(toPg(sql), params);
    return res.rows;
  };
  const one = async (sql, params = []) => (await q(sql, params))[0] || null;

  return {
    engine: 'postgres',
    async init() {
      // One statement at a time: works on pg pools and on engines that reject
      // multi-statement queries.
      const statements = SCHEMA.split(';').map((x) => x.trim()).filter(Boolean);
      for (const statement of statements) {
        await pool.query(statement);
      }
    },
    async close() {
      if (pool.end) await pool.end();
    },

    async createUser({ email, name, passwordHash, lang = 'ar', theme = 'dark' }) {
      const id = `usr_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
      const row = await one(
        `INSERT INTO users (id, email, name, password_hash, lang, theme, system_prompt, privacy_ack, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?) RETURNING *`,
        [id, String(email).trim().toLowerCase(), String(name).trim(), passwordHash, lang, theme, nowIso()]
      );
      return row;
    },
    getUserByEmail: (email) => one('SELECT * FROM users WHERE email = ?', [String(email || '').trim().toLowerCase()]),
    getUserById: (id) => one('SELECT * FROM users WHERE id = ?', [id]),
    async updateUser(id, patch) {
      const allowed = ['name', 'lang', 'theme', 'system_prompt', 'privacy_ack'];
      const keys = Object.keys(patch).filter((k) => allowed.includes(k));
      if (!keys.length) return one('SELECT * FROM users WHERE id = ?', [id]);
      return one(`UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ? RETURNING *`, [
        ...keys.map((k) => patch[k]),
        id,
      ]);
    },
    async deleteUser(id) {
      await q('DELETE FROM users WHERE id = ?', [id]);
    },

    async createSession(userId, days = 30) {
      const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
      const created = new Date();
      const expires = new Date(created.getTime() + days * 86400_000);
      await q('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [
        token,
        userId,
        created.toISOString(),
        expires.toISOString(),
      ]);
      return { token, expiresAt: expires.toISOString() };
    },
    async sessionUser(token) {
      if (!token) return null;
      const row = await one('SELECT * FROM sessions WHERE token = ?', [token]);
      if (!row) return null;
      if (new Date(row.expires_at).getTime() < Date.now()) {
        await q('DELETE FROM sessions WHERE token = ?', [token]);
        return null;
      }
      return one('SELECT * FROM users WHERE id = ?', [row.user_id]);
    },
    async deleteSession(token) {
      if (token) await q('DELETE FROM sessions WHERE token = ?', [token]);
    },

    async listConversations(userId) {
      const rows = await q(
        `SELECT c.id, c.title, c.created_at, c.updated_at,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
           FROM conversations c
          WHERE c.user_id = ?
          ORDER BY c.updated_at DESC`,
        [userId]
      );
      return rows.map((c) => ({
        id: c.id,
        title: c.title,
        createdAt: c.created_at,
        updatedAt: c.updated_at,
        messageCount: Number(c.message_count || 0),
      }));
    },
    getConversation: (id, userId) => one('SELECT * FROM conversations WHERE id = ? AND user_id = ?', [id, userId]),
    async createConversation(userId, title) {
      const ts = nowIso();
      return one(
        'INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING *',
        [`cnv_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`, userId, title || 'New chat', ts, ts]
      );
    },
    async renameConversation(id, userId, title) {
      return one('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ? AND user_id = ? RETURNING *', [
        String(title).slice(0, 200),
        nowIso(),
        id,
        userId,
      ]);
    },
    async touchConversation(id) {
      await q('UPDATE conversations SET updated_at = ? WHERE id = ?', [nowIso(), id]);
    },
    async deleteConversation(id, userId) {
      const rows = await q('DELETE FROM conversations WHERE id = ? AND user_id = ? RETURNING id', [id, userId]);
      return rows.length > 0;
    },

    async listMessages(conversationId) {
      const rows = await q('SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq ASC', [conversationId]);
      return rows.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        status: m.status,
        seq: Number(m.seq),
        provider: m.provider,
        model: m.model,
        createdAt: m.created_at,
      }));
    },
    async addMessage(conversationId, { role, content = '', status = 'complete', provider = null, model = null }) {
      const seqRow = await one(
        'SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM messages WHERE conversation_id = ?',
        [conversationId]
      );
      const seq = Number(seqRow.next);
      const id = `msg_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
      return one(
        `INSERT INTO messages (id, conversation_id, role, content, status, provider, model, seq, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
        [id, conversationId, role, content, status, provider, model, seq, nowIso()]
      );
    },
    async updateMessage(id, patch) {
      const keys = Object.keys(patch).filter((k) => ['content', 'status'].includes(k));
      if (!keys.length) return;
      await q(`UPDATE messages SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [
        ...keys.map((k) => patch[k]),
        id,
      ]);
    },
    lastAssistantMessage: (conversationId) =>
      one("SELECT * FROM messages WHERE conversation_id = ? AND role = 'assistant' ORDER BY seq DESC LIMIT 1", [
        conversationId,
      ]),
    async deleteMessagesFrom(conversationId, seq) {
      await q('DELETE FROM messages WHERE conversation_id = ? AND seq >= ?', [conversationId, seq]);
    },

    async bumpDailyCounter(key, day = new Date().toISOString().slice(0, 10)) {
      const row = await one(
        `INSERT INTO usage_counters (day, key, count) VALUES (?, ?, 1)
         ON CONFLICT (day, key) DO UPDATE SET count = usage_counters.count + 1
         RETURNING count`,
        [day, key]
      );
      return Number(row.count);
    },
    async peekDailyCounter(key, day = new Date().toISOString().slice(0, 10)) {
      const row = await one('SELECT count FROM usage_counters WHERE day = ? AND key = ?', [day, key]);
      return Number(row?.count || 0);
    },
  };
}
