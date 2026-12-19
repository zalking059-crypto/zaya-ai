/**
 * ZAYA AI - persistence layer.
 * Uses Node's built-in SQLite (node:sqlite, Node >= 22.5) so the app has
 * zero native build steps. WAL mode + foreign keys are enabled.
 */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });

export const dbFile = path.join(DATA_DIR, 'zaya.db');
export const db = new DatabaseSync(dbFile);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    lang          TEXT NOT NULL DEFAULT 'ar',
    theme         TEXT NOT NULL DEFAULT 'dark',
    system_prompt TEXT,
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

  CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, seq);
  CREATE INDEX IF NOT EXISTS idx_conv_user ON conversations(user_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_messages_role_created ON messages(role, created_at);
  CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);
  CREATE INDEX IF NOT EXISTS idx_conv_updated ON conversations(updated_at DESC);

  CREATE TABLE IF NOT EXISTS admin_logins (
    id      TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    email   TEXT NOT NULL,
    ip      TEXT,
    at      TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_admin_logins_at ON admin_logins(at DESC);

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
`);

/* Migrations for databases created by an earlier build. */
const userColumns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
if (!userColumns.includes('privacy_ack')) {
  db.exec('ALTER TABLE users ADD COLUMN privacy_ack INTEGER NOT NULL DEFAULT 0');
}
if (!userColumns.includes('is_admin')) {
  db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
}
if (!userColumns.includes('disabled')) {
  db.exec('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0');
}
if (!userColumns.includes('signup_ip')) {
  db.exec('ALTER TABLE users ADD COLUMN signup_ip TEXT');
}
if (!userColumns.includes('email_verified')) {
  db.exec('ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1');
  db.exec('ALTER TABLE users ADD COLUMN email_verified_at TEXT');
}
if (!userColumns.includes('google_id')) {
  db.exec('ALTER TABLE users ADD COLUMN google_id TEXT');
}

/* Visits: add the kind column for databases created before it existed. */
const visitCols = db.prepare('PRAGMA table_info(visits)').all().map((c) => c.name);
if (visitCols.length && !visitCols.includes('kind')) {
  db.exec("ALTER TABLE visits ADD COLUMN kind TEXT NOT NULL DEFAULT 'page'");
}

/* Image generation was removed: drop its table and stored bytes if present. */
db.exec('DROP TABLE IF EXISTS images');

/* Soft delete: a deleted conversation stays in the database for the admin. */
const convColumns = db.prepare('PRAGMA table_info(conversations)').all().map((c) => c.name);
if (!convColumns.includes('deleted_at')) {
  db.exec('ALTER TABLE conversations ADD COLUMN deleted_at TEXT');
}

export const nowIso = () => new Date().toISOString();

/** Short, URL-safe, prefixed identifier. */
export const newId = (prefix) => `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;

/* ---------------------------------------------------------------- users */

export function createUser({ email, name, passwordHash = '', googleId = null, lang = 'ar', theme = 'dark', signupIp = null }) {
  const user = {
    id: newId('usr'),
    email: email.trim().toLowerCase(),
    name: name.trim(),
    password_hash: passwordHash,
    google_id: googleId,
    lang,
    theme,
    system_prompt: null,
    email_verified: googleId ? 1 : 0,
    signup_ip: signupIp || null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, google_id, lang, theme, system_prompt, email_verified, signup_ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    user.id,
    user.email,
    user.name,
    user.password_hash,
    user.google_id,
    user.lang,
    user.theme,
    null,
    user.email_verified,
    user.signup_ip,
    user.created_at
  );
  return user;
}

export function getUserByGoogleId(googleId) {
  if (!googleId) return null;
  return db.prepare('SELECT * FROM users WHERE google_id = ?').get(String(googleId)) || null;
}

export function linkGoogleAccount(userId, googleId) {
  db.prepare('UPDATE users SET google_id = ? WHERE id = ?').run(String(googleId), userId);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(userId) || null;
}

export const getUserByEmail = (email) =>
  db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim().toLowerCase());

export const getUserById = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);

export function updateUser(id, patch) {
  const allowed = ['name', 'lang', 'theme', 'system_prompt', 'privacy_ack'];
  const keys = Object.keys(patch).filter((k) => allowed.includes(k));
  if (!keys.length) return getUserById(id);
  const sql = `UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`;
  db.prepare(sql).run(...keys.map((k) => patch[k]), id);
  return getUserById(id);
}

export const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  lang: u.lang,
  theme: u.theme,
  systemPrompt: u.system_prompt || '',
  privacyAck: !!u.privacy_ack,
  isAdmin: !!u.is_admin,
  disabled: !!u.disabled,
  createdAt: u.created_at,
});

/* ------------------------------------------------------------ admin data */

export function listUsers({ search = '', limit = 100 } = {}) {
  const like = `%${String(search).trim().toLowerCase()}%`;
  const rows = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.created_at, u.is_admin, u.disabled, u.lang,
              (SELECT COUNT(*) FROM conversations c WHERE c.user_id = u.id) AS conversations,
              (SELECT COUNT(*) FROM messages m JOIN conversations c2 ON c2.id = m.conversation_id
                 WHERE c2.user_id = u.id) AS messages
         FROM users u
        WHERE lower(u.email) LIKE ? OR lower(u.name) LIKE ?
        ORDER BY u.created_at DESC
        LIMIT ?`
    )
    .all(like, like, limit);
  return rows.map((u) => ({
    id: u.id,
    email: u.email,
    name: u.name,
    createdAt: u.created_at,
    lang: u.lang,
    isAdmin: !!u.is_admin,
    disabled: !!u.disabled,
    conversations: Number(u.conversations || 0),
    messages: Number(u.messages || 0),
  }));
}

export function setUserDisabled(id, disabled) {
  db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(disabled ? 1 : 0, id);
  if (disabled) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
}

export function listAllConversations({ search = '', limit = 100 } = {}) {
  const like = `%${String(search).trim().toLowerCase()}%`;
  const rows = db
    .prepare(
      `SELECT c.id, c.title, c.updated_at, c.deleted_at, u.email, u.name,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c JOIN users u ON u.id = c.user_id
        WHERE lower(c.title) LIKE ? OR lower(u.email) LIKE ?
        ORDER BY (c.deleted_at IS NOT NULL), c.updated_at DESC
        LIMIT ?`
    )
    .all(like, like, limit);
  return rows.map((c) => ({
    id: c.id,
    title: c.title,
    updatedAt: c.updated_at,
    deletedAt: c.deleted_at || null,
    email: c.email,
    name: c.name,
    messages: Number(c.message_count || 0),
  }));
}

export function adminStats() {
  const q = (sql) => db.prepare(sql).get();
  const users = q('SELECT COUNT(*) AS n FROM users');
  const convs = q('SELECT COUNT(*) AS n FROM conversations WHERE deleted_at IS NULL');
  const deletedConvs = q('SELECT COUNT(*) AS n FROM conversations WHERE deleted_at IS NOT NULL');
  const convsTotal = q('SELECT COUNT(*) AS n FROM conversations');
  const msgs = q('SELECT COUNT(*) AS n FROM messages');
  const signupsToday = q(
    "SELECT COUNT(*) AS n FROM users WHERE date(created_at) = date('now')"
  );
  const signupsWeek = q(
    "SELECT COUNT(*) AS n FROM users WHERE created_at >= datetime('now', '-7 days')"
  );
  const msgsToday = q(
    "SELECT COUNT(*) AS n FROM messages WHERE role = 'user' AND date(created_at) = date('now')"
  );
  const activeWeek = q(
    `SELECT COUNT(DISTINCT c.user_id) AS n FROM messages m
       JOIN conversations c ON c.id = m.conversation_id
      WHERE m.role = 'user' AND m.created_at >= datetime('now', '-7 days')`
  );
  const models = db
    .prepare(
      `SELECT COALESCE(model, 'unknown') AS model, COUNT(*) AS n
         FROM messages WHERE role = 'assistant' AND model IS NOT NULL
        GROUP BY model ORDER BY n DESC LIMIT 10`
    )
    .all();
  const daily = db
    .prepare(
      `SELECT date(created_at) AS day, COUNT(*) AS n FROM messages
        WHERE role = 'user' AND created_at >= datetime('now', '-14 days')
        GROUP BY day ORDER BY day`
    )
    .all();
  return {
    users: Number(users.n),
    conversations: Number(convs.n),
    deletedConversations: Number(deletedConvs.n),
    conversationsTotal: Number(convsTotal.n),
    messages: Number(msgs.n),
    signupsToday: Number(signupsToday.n),
    signupsWeek: Number(signupsWeek.n),
    messagesToday: Number(msgsToday.n),
    activeUsersWeek: Number(activeWeek.n),
    models: models.map((m) => ({ model: m.model, count: Number(m.n) })),
    daily: daily.map((d) => ({ day: d.day, count: Number(d.n) })),
  };
}

export function getSettings() {
  const rows = db.prepare('SELECT key, value FROM site_settings').all();
  const out = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

export function setSettings(patch) {
  const stmt = db.prepare(
    'INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  for (const [k, v] of Object.entries(patch)) stmt.run(k, String(v));
  return getSettings();
}

export function logAdminLogin({ userId, email, ip }) {
  db.prepare('INSERT INTO admin_logins (id, user_id, email, ip, at) VALUES (?, ?, ?, ?, ?)').run(
    newId('adm'),
    userId,
    email,
    ip || '',
    nowIso()
  );
}

export function listAdminLogins(limit = 50) {
  return db
    .prepare('SELECT email, ip, at FROM admin_logins ORDER BY at DESC LIMIT ?')
    .all(limit);
}


/* -------------------------------------------------------- usage counters */

const today = () => new Date().toISOString().slice(0, 10);

/** Increments a daily counter and returns the new value (1 on first use). */
export function bumpDailyCounter(key, day = today()) {
  db.prepare(
    `INSERT INTO usage_counters (day, key, count) VALUES (?, ?, 1)
     ON CONFLICT(day, key) DO UPDATE SET count = count + 1`
  ).run(day, key);
  const row = db.prepare('SELECT count FROM usage_counters WHERE day = ? AND key = ?').get(day, key);
  return Number(row?.count || 0);
}

export function peekDailyCounter(key, day = today()) {
  const row = db.prepare('SELECT count FROM usage_counters WHERE day = ? AND key = ?').get(day, key);
  return Number(row?.count || 0);
}

/* ------------------------------------------------------------- sessions */

export function createSession(userId, days = 30) {
  const token = crypto.randomBytes(32).toString('hex');
  const created = new Date();
  const expires = new Date(created.getTime() + days * 86400_000);
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    created.toISOString(),
    expires.toISOString()
  );
  return { token, expiresAt: expires.toISOString() };
}

export function sessionUser(token) {
  if (!token) return null;
  const row = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return getUserById(row.user_id) || null;
}

export const deleteSession = (token) => {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
};

/* -------------------------------------------------------- conversations */

/** Extends a session's expiry (sliding window). Returns the new ISO expiry. */
export function renewSession(token, days = 30) {
  if (!token) return null;
  const expires = new Date(Date.now() + days * 86400_000).toISOString();
  db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run(expires, token);
  return expires;
}

/** Stored message count for one conversation (caps live in routes/chat.js). */
export function countMessages(conversationId) {
  const row = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ?').get(conversationId);
  return Number(row?.n || 0);
}

export function countConversations(userId) {
  const row = db.prepare('SELECT COUNT(*) AS n FROM conversations WHERE user_id = ?').get(userId);
  return Number(row?.n || 0);
}

export function countUserMessagesSince(userId, sinceIso) {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id
        WHERE c.user_id = ? AND m.role = 'user' AND m.created_at >= ?`
    )
    .get(userId, sinceIso);
  return Number(row?.n || 0);
}

export function listConversations(userId) {
  return db
    .prepare(
      `SELECT c.id, c.title, c.created_at, c.updated_at,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c
        WHERE c.user_id = ? AND c.deleted_at IS NULL
        ORDER BY c.updated_at DESC`
    )
    .all(userId)
    .map((c) => ({
      id: c.id,
      title: c.title,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
      messageCount: Number(c.message_count || 0),
    }));
}

export const getConversation = (id, userId) =>
  db
    .prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
    .get(id, userId);

export function createConversation(userId, title) {
  const ts = nowIso();
  const conv = { id: newId('cnv'), user_id: userId, title: title || 'New chat', created_at: ts, updated_at: ts };
  db.prepare('INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    conv.id,
    conv.user_id,
    conv.title,
    conv.created_at,
    conv.updated_at
  );
  return conv;
}

export function renameConversation(id, userId, title) {
  db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
    String(title).slice(0, 200),
    nowIso(),
    id,
    userId
  );
  return getConversation(id, userId);
}

export function touchConversation(id) {
  db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(nowIso(), id);
}

/**
 * Soft delete: the conversation disappears for its owner, while the row and its
 * messages stay so the admin panel can still review it.
 */
export function deleteConversation(id, userId) {
  const res = db
    .prepare('UPDATE conversations SET deleted_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
    .run(nowIso(), id, userId);
  return res.changes > 0;
}

/* ------------------------------------------------------------- messages */

export function listMessages(conversationId) {
  return db
    .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY seq ASC')
    .all(conversationId)
    .map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      status: m.status,
      seq: m.seq,
      provider: m.provider,
      model: m.model,
      createdAt: m.created_at,
    }));
}

function nextSeq(conversationId) {
  const row = db
    .prepare('SELECT COALESCE(MAX(seq), 0) AS s FROM messages WHERE conversation_id = ?')
    .get(conversationId);
  return Number(row.s) + 1;
}

export function addMessage(conversationId, { role, content = '', status = 'complete', provider = null, model = null }) {
  const seq = nextSeq(conversationId);
  const msg = {
    id: newId('msg'),
    conversation_id: conversationId,
    role,
    content,
    status,
    provider,
    model,
    seq,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO messages (id, conversation_id, role, content, status, provider, model, seq, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    msg.id,
    msg.conversation_id,
    msg.role,
    msg.content,
    msg.status,
    msg.provider,
    msg.model,
    msg.seq,
    msg.created_at
  );
  return msg;
}

export function updateMessage(id, patch) {
  const keys = Object.keys(patch).filter((k) => ['content', 'status'].includes(k));
  if (!keys.length) return;
  db.prepare(`UPDATE messages SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(
    ...keys.map((k) => patch[k]),
    id
  );
}

export const deleteMessage = (id) => db.prepare('DELETE FROM messages WHERE id = ?').run(id);

export function lastAssistantMessage(conversationId) {
  return db
    .prepare("SELECT * FROM messages WHERE conversation_id = ? AND role = 'assistant' ORDER BY seq DESC LIMIT 1")
    .get(conversationId);
}

export function deleteMessagesFrom(conversationId, seq) {
  db.prepare('DELETE FROM messages WHERE conversation_id = ? AND seq >= ?').run(conversationId, seq);
}

/* ------------------------------------------------------------------ visits */

export function logVisit(v) {
  db.prepare(
    `INSERT INTO visits (id, at, path, ip, user_agent, device, browser, os, country, referrer, user_id, kind, visitor)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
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
    v.visitor
  );
}

export function listVisits({ search = '', from = null, to = null, kind = null, limit = 300 } = {}) {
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
      '(v.path LIKE ? OR v.ip LIKE ? OR v.device LIKE ? OR v.browser LIKE ? OR v.os LIKE ? OR v.country LIKE ? OR u.email LIKE ?)'
    );
    params.push(like, like, like, like, like, like, like);
  }
  const rows = db
    .prepare(
      `SELECT v.*, u.email FROM visits v LEFT JOIN users u ON u.id = v.user_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY v.at DESC LIMIT ?`
    )
    .all(...params, limit);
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
}

export function visitStats({ dayStart, weekStart }) {
  const one = (sql, params = []) => db.prepare(sql).get(...params) || {};
  const total = one("SELECT COUNT(*) AS n FROM visits WHERE kind = 'page'");
  const today = one(
    "SELECT COUNT(*) AS n, COUNT(DISTINCT visitor) AS u, COUNT(user_id) AS s FROM visits WHERE at >= ? AND kind = 'page'",
    [dayStart]
  );
  const week = one(
    "SELECT COUNT(*) AS n, COUNT(DISTINCT visitor) AS u FROM visits WHERE at >= ? AND kind = 'page'",
    [weekStart]
  );
  const loginsToday = one(
    "SELECT COUNT(*) AS n FROM visits WHERE at >= ? AND kind IN ('login','signup')",
    [dayStart]
  );
  const signupsToday = one("SELECT COUNT(*) AS n FROM visits WHERE at >= ? AND kind = 'signup'", [dayStart]);
  const loginsWeek = one("SELECT COUNT(*) AS n FROM visits WHERE at >= ? AND kind IN ('login','signup')", [weekStart]);
  const loginsTotal = one("SELECT COUNT(*) AS n FROM visits WHERE kind IN ('login','signup')");
  const todayRows = db
    .prepare("SELECT at FROM visits WHERE at >= ? AND kind = 'page' ORDER BY at LIMIT 20000")
    .all(dayStart);
  return {
    total: Number(total.n || 0),
    today: Number(today.n || 0),
    todayVisitors: Number(today.u || 0),
    todaySignedIn: Number(today.s || 0),
    week: Number(week.n || 0),
    weekVisitors: Number(week.u || 0),
    loginsToday: Number(loginsToday.n || 0),
    signupsToday: Number(signupsToday.n || 0),
    loginsWeek: Number(loginsWeek.n || 0),
    loginsTotal: Number(loginsTotal.n || 0),
    todayTimes: todayRows.map((r) => r.at),
  };
}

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
