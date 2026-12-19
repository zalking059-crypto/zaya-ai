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
    updated_at TEXT NOT NULL,
    deleted_at TEXT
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

  CREATE TABLE IF NOT EXISTS image_docs (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    conversation_id TEXT,
    prompt          TEXT NOT NULL DEFAULT '',
    mime            TEXT NOT NULL DEFAULT 'image/jpeg',
    size_bytes      INTEGER NOT NULL,
    data            BYTEA NOT NULL,
    created_at      TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chat_files (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    mime            TEXT NOT NULL,
    kind            TEXT NOT NULL,
    size_bytes      INTEGER NOT NULL,
    text_content    TEXT,
    data            BYTEA NOT NULL,
    created_at      TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pdf_docs (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    conversation_id TEXT,
    filename        TEXT NOT NULL,
    title           TEXT NOT NULL DEFAULT '',
    size_bytes      INTEGER NOT NULL,
    data            BYTEA NOT NULL,
    created_at      TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS email_codes (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL,
    salt        TEXT NOT NULL,
    code_hash   TEXT NOT NULL,
    expires_at  TEXT NOT NULL,
    attempts    INTEGER NOT NULL DEFAULT 0,
    consumed_at TEXT,
    created_at  TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_email_codes_user ON email_codes(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS app_login_codes (
    code       TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at    TEXT
  );

  CREATE TABLE IF NOT EXISTS admin_logins (
    id      TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    email   TEXT NOT NULL,
    ip      TEXT,
    at      TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS site_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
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
  CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_messages_role_created ON messages(role, created_at);
  CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);
  CREATE INDEX IF NOT EXISTS idx_admin_logins_at ON admin_logins(at DESC);
  CREATE INDEX IF NOT EXISTS idx_conv_updated ON conversations(updated_at DESC);

  CREATE TABLE IF NOT EXISTS visits (
    id         TEXT PRIMARY KEY,
    at         TEXT NOT NULL,
    path       TEXT NOT NULL,
    ip         TEXT,
    user_agent TEXT,
    device     TEXT,
    browser    TEXT,
    os         TEXT,
    country    TEXT,
    referrer   TEXT,
    user_id    TEXT,
    kind       TEXT NOT NULL DEFAULT 'page',
    visitor    TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_visits_at ON visits(at DESC);
  CREATE INDEX IF NOT EXISTS idx_visits_visitor ON visits(visitor, at DESC);

  CREATE TABLE IF NOT EXISTS ai_events (
    id      TEXT PRIMARY KEY,
    at      TEXT NOT NULL,
    kind    TEXT NOT NULL,
    code    TEXT,
    model   TEXT,
    user_id TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_ai_events_at ON ai_events(at DESC);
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
      // TLS with full certificate verification against Node's root CAs.
      // PG_NO_VERIFY=1 is the escape hatch for a provider with a private CA.
      ssl: /localhost|127\.0\.0\.1/.test(connectionString)
        ? false
        : { rejectUnauthorized: process.env.PG_NO_VERIFY !== '1' },
      // Small pool on purpose: Neon's pooler already multiplexes, and the free
      // tier caps connections per branch. Raise PG_POOL_MAX when the plan does.
      max: Number(process.env.PG_POOL_MAX || 5),
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 15_000,
      maxUses: 5_000,
      allowExitOnIdle: true,
      application_name: 'zaya-ai',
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
      // additive migrations for databases created by an earlier build
      await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin INTEGER NOT NULL DEFAULT 0');
      await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled INTEGER NOT NULL DEFAULT 0');
      await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS privacy_ack INTEGER NOT NULL DEFAULT 0');
      await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT');
      await pool.query('CREATE INDEX IF NOT EXISTS idx_users_google ON users(google_id)');
      // Image generation was removed: drop its table and stored bytes if present.
      await pool.query('DROP TABLE IF EXISTS images');
      await pool.query('ALTER TABLE conversations ADD COLUMN IF NOT EXISTS deleted_at TEXT');
      await pool.query("ALTER TABLE visits ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'page'");
      // Existing accounts are treated as verified; new sign-ups are inserted
      // with email_verified = 0 and must confirm the code sent to them.
      await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified INTEGER NOT NULL DEFAULT 1');
      await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TEXT');
      await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_ip TEXT');
    },
    async close() {
      if (pool.end) await pool.end();
    },

    async createUser({ email, name, passwordHash = '', googleId = null, lang = 'ar', theme = 'dark', signupIp = null }) {
      const id = `usr_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
      const row = await one(
        `INSERT INTO users (id, email, name, password_hash, google_id, lang, theme, system_prompt, privacy_ack, email_verified, signup_ip, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?) RETURNING *`,
        [
          id,
          String(email).trim().toLowerCase(),
          String(name).trim(),
          passwordHash,
          googleId,
          lang,
          theme,
          googleId ? 1 : 0,
          signupIp || null,
          nowIso(),
        ]
      );
      return row;
    },
    async setEmailVerified(userId, verified = true) {
      await q('UPDATE users SET email_verified = ?, email_verified_at = ? WHERE id = ?', [
        verified ? 1 : 0,
        verified ? nowIso() : null,
        String(userId),
      ]);
    },
    async setUserEmail(userId, email) {
      return one('UPDATE users SET email = ? WHERE id = ? RETURNING *', [String(email).trim().toLowerCase(), String(userId)]);
    },
    async createEmailCode({ id, userId, salt, codeHash, expiresAt }) {
      await q('UPDATE email_codes SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL', [nowIso(), String(userId)]);
      await q(
        'INSERT INTO email_codes (id, user_id, salt, code_hash, expires_at, attempts, consumed_at, created_at) VALUES (?, ?, ?, ?, ?, 0, NULL, ?)',
        [String(id), String(userId), String(salt), String(codeHash), String(expiresAt), nowIso()]
      );
    },
    async activeEmailCode(userId) {
      return one(
        'SELECT * FROM email_codes WHERE user_id = ? AND consumed_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1',
        [String(userId), nowIso()]
      );
    },
    async bumpEmailCodeAttempts(id) {
      await q('UPDATE email_codes SET attempts = attempts + 1 WHERE id = ?', [String(id)]);
    },
    async consumeEmailCode(id) {
      await q('UPDATE email_codes SET consumed_at = ? WHERE id = ?', [nowIso(), String(id)]);
    },
    async countEmailCodesSince(userId, sinceIso) {
      const row = await one('SELECT COUNT(*)::int AS n FROM email_codes WHERE user_id = ? AND created_at > ?', [
        String(userId),
        String(sinceIso),
      ]);
      return row ? Number(row.n) : 0;
    },
    async createAppLoginCode(code, userId, ttlSeconds = 180) {
      const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
      await q('INSERT INTO app_login_codes (code, user_id, expires_at, used_at) VALUES (?, ?, ?, NULL)', [
        String(code),
        String(userId),
        expiresAt,
      ]);
    },
    async consumeAppLoginCode(code) {
      if (!code) return null;
      const row = await one(
        'UPDATE app_login_codes SET used_at = ? WHERE code = ? AND used_at IS NULL AND expires_at > ? RETURNING user_id',
        [nowIso(), String(code), nowIso()]
      );
      return row ? row.user_id : null;
    },
    getUserByGoogleId: (googleId) => (googleId ? one('SELECT * FROM users WHERE google_id = ?', [String(googleId)]) : null),
    async linkGoogleAccount(userId, googleId) {
      return one('UPDATE users SET google_id = ? WHERE id = ? RETURNING *', [String(googleId), userId]);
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
    async setPasswordHash(id, hash) {
      await q('UPDATE users SET password_hash = ? WHERE id = ?', [String(hash), id]);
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
    async deleteOtherSessions(userId, keepToken) {
      if (!userId) return;
      if (keepToken) {
        await q('DELETE FROM sessions WHERE user_id = ? AND token <> ?', [String(userId), String(keepToken)]);
      } else {
        await q('DELETE FROM sessions WHERE user_id = ?', [String(userId)]);
      }
    },
    async countSignupsFromIp(ip, sinceIso) {
      if (!ip) return 0;
      const row = await one('SELECT COUNT(*)::int AS n FROM users WHERE signup_ip = ? AND created_at > ?', [
        String(ip),
        String(sinceIso),
      ]);
      return row ? Number(row.n) : 0;
    },
    async renewSession(token, days = 30) {
      if (!token) return null;
      const expires = new Date(Date.now() + days * 86400_000).toISOString();
      await q('UPDATE sessions SET expires_at = ? WHERE token = ?', [expires, token]);
      return expires;
    },
    async countMessages(conversationId) {
      const row = await one('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ?', [conversationId]);
      return Number(row?.n || 0);
    },
    async countConversations(userId) {
      const row = await one('SELECT COUNT(*) AS n FROM conversations WHERE user_id = ?', [userId]);
      return Number(row?.n || 0);
    },
    async countUserMessagesSince(userId, sinceIso) {
      const row = await one(
        `SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
          WHERE c.user_id = ? AND m.role = 'user' AND m.created_at::timestamptz >= ?::timestamptz`,
        [userId, sinceIso]
      );
      return Number(row?.n || 0);
    },

    async listConversations(userId) {
      const rows = await q(
        `SELECT c.id, c.title, c.created_at, c.updated_at,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
           FROM conversations c
          WHERE c.user_id = ? AND c.deleted_at IS NULL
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
    getConversation: (id, userId) =>
      one('SELECT * FROM conversations WHERE id = ? AND user_id = ? AND deleted_at IS NULL', [id, userId]),
    getConversationById: (id) => one('SELECT * FROM conversations WHERE id = ?', [id]),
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
      // Soft delete: hidden from the owner, kept for the admin panel.
      const rows = await q(
        'UPDATE conversations SET deleted_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL RETURNING id',
        [nowIso(), id, userId]
      );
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

    /* ---------------------------------------------------- chat uploads */
    async addChatFile({ userId, name, mime, kind, sizeBytes, textContent = null, data }) {
      const id = `fil_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
      await q(
        `INSERT INTO chat_files (id, user_id, name, mime, kind, size_bytes, text_content, data, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, userId, name, mime, kind, sizeBytes, textContent, data, nowIso()]
      );
      return { id, name, kind, sizeBytes };
    },
    async getChatFile(id, userId) {
      const row = await one('SELECT * FROM chat_files WHERE id = ? AND user_id = ?', [id, userId]);
      if (!row) return null;
      return {
        id: row.id,
        userId: row.user_id,
        name: row.name,
        mime: row.mime,
        kind: row.kind,
        sizeBytes: Number(row.size_bytes),
        textContent: row.text_content,
        data: row.data,
        createdAt: row.created_at,
      };
    },

    /* ------------------------------------------------- generated images */
    async addImageDoc({ userId, conversationId = null, prompt = '', mime = 'image/jpeg', sizeBytes, data }) {
      const id = `img_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
      await q(
        `INSERT INTO image_docs (id, user_id, conversation_id, prompt, mime, size_bytes, data, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, userId, conversationId, prompt, mime, sizeBytes, data, nowIso()]
      );
      return { id, mime, sizeBytes };
    },
    async getImageDoc(id, userId) {
      const row = await one('SELECT * FROM image_docs WHERE id = ? AND user_id = ?', [id, userId]);
      if (!row) return null;
      return {
        id: row.id,
        userId: row.user_id,
        prompt: row.prompt,
        mime: row.mime,
        sizeBytes: Number(row.size_bytes),
        data: row.data,
        createdAt: row.created_at,
      };
    },

    /* ---------------------------------------------------- generated PDFs */
    async addPdfDoc({ userId, conversationId = null, filename, title = '', sizeBytes, data }) {
      const id = `pdf_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
      await q(
        `INSERT INTO pdf_docs (id, user_id, conversation_id, filename, title, size_bytes, data, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, userId, conversationId, filename, title, sizeBytes, data, nowIso()]
      );
      return { id, filename, title, sizeBytes };
    },
    async getPdfDoc(id, userId) {
      const row = await one('SELECT * FROM pdf_docs WHERE id = ? AND user_id = ?', [id, userId]);
      if (!row) return null;
      return {
        id: row.id,
        userId: row.user_id,
        conversationId: row.conversation_id,
        filename: row.filename,
        title: row.title,
        sizeBytes: Number(row.size_bytes),
        data: row.data,
        createdAt: row.created_at,
      };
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

    /* -------------------------------------------------------- admin data */
    async listUsers({ search = '', limit = 100 } = {}) {
      const like = `%${String(search).trim().toLowerCase()}%`;
      const rows = await q(
        `SELECT u.id, u.email, u.name, u.created_at, u.is_admin, u.disabled, u.lang,
                (SELECT COUNT(*) FROM conversations c WHERE c.user_id = u.id) AS conversations,
                (SELECT COUNT(*) FROM messages m JOIN conversations c2 ON c2.id = m.conversation_id
                   WHERE c2.user_id = u.id) AS messages
           FROM users u
          WHERE lower(u.email) LIKE ? OR lower(u.name) LIKE ?
          ORDER BY u.created_at DESC
          LIMIT ?`,
        [like, like, limit]
      );
      return rows.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        createdAt: u.created_at,
        lang: u.lang,
        isAdmin: !!Number(u.is_admin),
        disabled: !!Number(u.disabled),
        conversations: Number(u.conversations || 0),
        messages: Number(u.messages || 0),
      }));
    },
    async setUserDisabled(id, disabled) {
      await q('UPDATE users SET disabled = ? WHERE id = ?', [disabled ? 1 : 0, id]);
      if (disabled) await q('DELETE FROM sessions WHERE user_id = ?', [id]);
    },
    async listAllConversations({ search = '', limit = 100 } = {}) {
      const like = `%${String(search).trim().toLowerCase()}%`;
      const rows = await q(
        `SELECT c.id, c.title, c.updated_at, c.deleted_at, u.email, u.name,
                (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
           FROM conversations c JOIN users u ON u.id = c.user_id
          WHERE lower(c.title) LIKE ? OR lower(u.email) LIKE ?
          ORDER BY (c.deleted_at IS NOT NULL), c.updated_at DESC
          LIMIT ?`,
        [like, like, limit]
      );
      return rows.map((c) => ({
        id: c.id,
        title: c.title,
        updatedAt: c.updated_at,
        deletedAt: c.deleted_at || null,
        email: c.email,
        name: c.name,
        messages: Number(c.message_count || 0),
      }));
    },
    async adminStats() {
      const one_ = async (sql, params = []) => (await one(sql, params)) || {};
      const users = await one_('SELECT COUNT(*) AS n FROM users');
      const convs = await one_('SELECT COUNT(*) AS n FROM conversations WHERE deleted_at IS NULL');
      const deletedConvs = await one_('SELECT COUNT(*) AS n FROM conversations WHERE deleted_at IS NOT NULL');
      const convsTotal = await one_('SELECT COUNT(*) AS n FROM conversations');
      const msgs = await one_('SELECT COUNT(*) AS n FROM messages');
      const signupsToday = await one_("SELECT COUNT(*) AS n FROM users WHERE created_at::date = CURRENT_DATE");
      const signupsWeek = await one_("SELECT COUNT(*) AS n FROM users WHERE created_at::timestamptz >= now() - interval '7 days'");
      const msgsToday = await one_(
        "SELECT COUNT(*) AS n FROM messages WHERE role = 'user' AND created_at::date = CURRENT_DATE"
      );
      const activeWeek = await one_(
        `SELECT COUNT(DISTINCT c.user_id) AS n FROM messages m
           JOIN conversations c ON c.id = m.conversation_id
          WHERE m.role = 'user' AND m.created_at::timestamptz >= now() - interval '7 days'`
      );
      const models = await q(
        `SELECT COALESCE(model, 'unknown') AS model, COUNT(*) AS n
           FROM messages WHERE role = 'assistant' AND model IS NOT NULL
          GROUP BY model ORDER BY n DESC LIMIT 10`
      );
      const daily = await q(
        `SELECT to_char(created_at::date, 'YYYY-MM-DD') AS day, COUNT(*) AS n
           FROM messages WHERE role = 'user' AND created_at::timestamptz >= now() - interval '14 days'
          GROUP BY day ORDER BY day`
      );
      return {
        users: Number(users.n || 0),
        conversations: Number(convs.n || 0),
        deletedConversations: Number(deletedConvs.n || 0),
        conversationsTotal: Number(convsTotal.n || 0),
        messages: Number(msgs.n || 0),
        signupsToday: Number(signupsToday.n || 0),
        signupsWeek: Number(signupsWeek.n || 0),
        messagesToday: Number(msgsToday.n || 0),
        activeUsersWeek: Number(activeWeek.n || 0),
        models: models.map((m) => ({ model: m.model, count: Number(m.n) })),
        daily: daily.map((d) => ({ day: d.day, count: Number(d.n) })),
      };
    },
    async getSettings() {
      const rows = await q('SELECT key, value FROM site_settings');
      const out = {};
      for (const r of rows) out[r.key] = r.value;
      return out;
    },
    async setSettings(patch) {
      for (const [k, v] of Object.entries(patch)) {
        await q(
          'INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
          [k, String(v)]
        );
      }
      return this.getSettings();
    },
    async logAdminLogin({ userId, email, ip }) {
      await q('INSERT INTO admin_logins (id, user_id, email, ip, at) VALUES (?, ?, ?, ?, ?)', [
        `adm_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`,
        userId,
        email,
        ip || '',
        nowIso(),
      ]);
    },
    async listAdminLogins(limit = 50) {
      return q('SELECT email, ip, at FROM admin_logins ORDER BY at DESC LIMIT ?', [limit]);
    },
    async logAiEvent(e) {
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
    async logVisit(v) {
      await q(
        `INSERT INTO visits (id, at, path, ip, user_agent, device, browser, os, country, referrer, user_id, kind, visitor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          v.id,
          v.at,
          v.path,
          v.ip,
          v.userAgent,
          v.device,
          v.browser,
          v.os,
          v.country,
          v.referrer,
          v.userId,
          v.kind || 'page',
          v.visitor,
        ]
      );
    },
    async listVisits({ search = '', from = null, to = null, kind = null, limit = 300 } = {}) {
      const where = [];
      const params = [];
      if (from) {
        where.push('v.at >= ?');
        params.push(from);
      }
      if (to) {
        where.push('v.at <= ?');
        params.push(to);
      }
      if (kind) {
        where.push('v.kind = ?');
        params.push(kind);
      }
      if (search) {
        const like = `%${search}%`;
        where.push(
          '(v.path ILIKE ? OR v.ip ILIKE ? OR v.device ILIKE ? OR v.browser ILIKE ? OR v.os ILIKE ? OR v.country ILIKE ? OR u.email ILIKE ?)'
        );
        params.push(like, like, like, like, like, like, like);
      }
      const rows = await q(
        `SELECT v.*, u.email FROM visits v LEFT JOIN users u ON u.id = v.user_id
         ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY v.at DESC LIMIT ?`,
        [...params, limit]
      );
      return rows.map((r) => ({
        id: r.id,
        at: r.at,
        path: r.path,
        ip: r.ip || '',
        device: r.device || '',
        browser: r.browser || '',
        os: r.os || '',
        country: r.country || '',
        referrer: r.referrer || '',
        kind: r.kind || 'page',
        email: r.email || null,
        visitor: r.visitor,
      }));
    },
    async visitStats({ dayStart, weekStart }) {
      const total = await one("SELECT COUNT(*) AS n FROM visits WHERE kind = 'page'");
      const today = await one(
        "SELECT COUNT(*) AS n, COUNT(DISTINCT visitor) AS u, COUNT(user_id) AS s FROM visits WHERE at >= ? AND kind = 'page'",
        [dayStart]
      );
      const week = await one(
        "SELECT COUNT(*) AS n, COUNT(DISTINCT visitor) AS u FROM visits WHERE at >= ? AND kind = 'page'",
        [weekStart]
      );
      const loginsToday = await one(
        "SELECT COUNT(*) AS n FROM visits WHERE at >= ? AND kind IN ('login','signup')",
        [dayStart]
      );
      const signupsToday = await one("SELECT COUNT(*) AS n FROM visits WHERE at >= ? AND kind = 'signup'", [dayStart]);
      const loginsWeek = await one(
        "SELECT COUNT(*) AS n FROM visits WHERE at >= ? AND kind IN ('login','signup')",
        [weekStart]
      );
      const loginsTotal = await one("SELECT COUNT(*) AS n FROM visits WHERE kind IN ('login','signup')");
      const todayRows = await q(
        "SELECT at FROM visits WHERE at >= ? AND kind = 'page' ORDER BY at LIMIT 20000",
        [dayStart]
      );
      return {
        total: Number(total?.n || 0),
        today: Number(today?.n || 0),
        todayVisitors: Number(today?.u || 0),
        todaySignedIn: Number(today?.s || 0),
        week: Number(week?.n || 0),
        weekVisitors: Number(week?.u || 0),
        loginsToday: Number(loginsToday?.n || 0),
        signupsToday: Number(signupsToday?.n || 0),
        loginsWeek: Number(loginsWeek?.n || 0),
        loginsTotal: Number(loginsTotal?.n || 0),
        todayTimes: todayRows.map((r) => r.at),
      };
    },
  };
}
