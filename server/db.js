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

  CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, seq);
  CREATE INDEX IF NOT EXISTS idx_conv_user ON conversations(user_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS usage_counters (
    day   TEXT NOT NULL,
    key   TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day, key)
  );
`);

/* Migrations for databases created by an earlier build. */
const userColumns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
if (!userColumns.includes('privacy_ack')) {
  db.exec('ALTER TABLE users ADD COLUMN privacy_ack INTEGER NOT NULL DEFAULT 0');
}

export const nowIso = () => new Date().toISOString();

/** Short, URL-safe, prefixed identifier. */
export const newId = (prefix) => `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;

/* ---------------------------------------------------------------- users */

export function createUser({ email, name, passwordHash, lang = 'ar', theme = 'dark' }) {
  const user = {
    id: newId('usr'),
    email: email.trim().toLowerCase(),
    name: name.trim(),
    password_hash: passwordHash,
    lang,
    theme,
    system_prompt: null,
    created_at: nowIso(),
  };
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, lang, theme, system_prompt, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(user.id, user.email, user.name, user.password_hash, user.lang, user.theme, null, user.created_at);
  return user;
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
  createdAt: u.created_at,
});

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

export function listConversations(userId) {
  return db
    .prepare(
      `SELECT c.id, c.title, c.created_at, c.updated_at,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
         FROM conversations c
        WHERE c.user_id = ?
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
  db.prepare('SELECT * FROM conversations WHERE id = ? AND user_id = ?').get(id, userId);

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

export function deleteConversation(id, userId) {
  const res = db.prepare('DELETE FROM conversations WHERE id = ? AND user_id = ?').run(id, userId);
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
