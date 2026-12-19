/**
 * SQLite engine (node:sqlite). Wraps the synchronous driver in the async
 * repository interface so routes never care which engine is active.
 */
import * as db from '../db.js';

export function createSqliteStore() {
  return {
    engine: 'sqlite',
    async init() {
      /* schema + migrations already applied on import of db.js */
      db.db.exec(`CREATE TABLE IF NOT EXISTS email_codes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        salt TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        consumed_at TEXT,
        created_at TEXT NOT NULL
      )`);
      db.db.exec(`CREATE TABLE IF NOT EXISTS chat_files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        mime TEXT NOT NULL,
        kind TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        text_content TEXT,
        data BLOB NOT NULL,
        created_at TEXT NOT NULL
      )`);
      db.db.exec(`CREATE TABLE IF NOT EXISTS image_docs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        conversation_id TEXT,
        prompt TEXT NOT NULL DEFAULT '',
        mime TEXT NOT NULL DEFAULT 'image/jpeg',
        size_bytes INTEGER NOT NULL,
        data BLOB NOT NULL,
        created_at TEXT NOT NULL
      )`);
      db.db.exec(`CREATE TABLE IF NOT EXISTS pdf_docs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        conversation_id TEXT,
        filename TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        size_bytes INTEGER NOT NULL,
        data BLOB NOT NULL,
        created_at TEXT NOT NULL
      )`);
      db.db.exec(`CREATE TABLE IF NOT EXISTS app_login_codes (
        code TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at TEXT
      )`);
    },

    async addChatFile({ userId, name, mime, kind, sizeBytes, textContent = null, data }) {
      const id = `fil_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
      db.db
        .prepare(
          `INSERT INTO chat_files (id, user_id, name, mime, kind, size_bytes, text_content, data, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, String(userId), String(name), String(mime), String(kind), Number(sizeBytes), textContent, data, new Date().toISOString());
      return { id, name, kind, sizeBytes };
    },
    async getChatFile(id, userId) {
      const row = db.db.prepare('SELECT * FROM chat_files WHERE id = ? AND user_id = ?').get(String(id), String(userId));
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

    async addImageDoc({ userId, conversationId = null, prompt = '', mime = 'image/jpeg', sizeBytes, data }) {
      const id = `img_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
      db.db
        .prepare(
          `INSERT INTO image_docs (id, user_id, conversation_id, prompt, mime, size_bytes, data, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, String(userId), conversationId, String(prompt), String(mime), Number(sizeBytes), data, new Date().toISOString());
      return { id, mime, sizeBytes };
    },
    async getImageDoc(id, userId) {
      const row = db.db.prepare('SELECT * FROM image_docs WHERE id = ? AND user_id = ?').get(String(id), String(userId));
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

    async addPdfDoc({ userId, conversationId = null, filename, title = '', sizeBytes, data }) {
      const id = `pdf_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
      db.db
        .prepare(
          `INSERT INTO pdf_docs (id, user_id, conversation_id, filename, title, size_bytes, data, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, String(userId), conversationId, String(filename), String(title), Number(sizeBytes), data, new Date().toISOString());
      return { id, filename, title, sizeBytes };
    },
    async getPdfDoc(id, userId) {
      const row = db.db.prepare('SELECT * FROM pdf_docs WHERE id = ? AND user_id = ?').get(String(id), String(userId));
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

    async createUser(u) {
      return db.createUser(u);
    },
    async getUserByEmail(email) {
      return db.getUserByEmail(email) || null;
    },
    async getUserById(id) {
      return db.getUserById(id) || null;
    },
    async updateUser(id, patch) {
      return db.updateUser(id, patch);
    },
    async setPasswordHash(id, hash) {
      db.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(String(hash), id);
    },
    async deleteUser(id) {
      db.db.prepare('DELETE FROM users WHERE id = ?').run(id);
    },

    async setEmailVerified(userId, verified = true) {
      db.db
        .prepare('UPDATE users SET email_verified = ?, email_verified_at = ? WHERE id = ?')
        .run(verified ? 1 : 0, verified ? new Date().toISOString() : null, String(userId));
    },
    async setUserEmail(userId, email) {
      db.db.prepare('UPDATE users SET email = ? WHERE id = ?').run(String(email).trim().toLowerCase(), String(userId));
      return db.getUserById(userId) || null;
    },
    async createEmailCode({ id, userId, salt, codeHash, expiresAt }) {
      const now = new Date().toISOString();
      db.db.prepare('UPDATE email_codes SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL').run(now, String(userId));
      db.db
        .prepare(
          'INSERT INTO email_codes (id, user_id, salt, code_hash, expires_at, attempts, consumed_at, created_at) VALUES (?, ?, ?, ?, ?, 0, NULL, ?)'
        )
        .run(String(id), String(userId), String(salt), String(codeHash), String(expiresAt), now);
    },
    async activeEmailCode(userId) {
      return (
        db.db
          .prepare(
            'SELECT * FROM email_codes WHERE user_id = ? AND consumed_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1'
          )
          .get(String(userId), new Date().toISOString()) || null
      );
    },
    async bumpEmailCodeAttempts(id) {
      db.db.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE id = ?').run(String(id));
    },
    async consumeEmailCode(id) {
      db.db.prepare('UPDATE email_codes SET consumed_at = ? WHERE id = ?').run(new Date().toISOString(), String(id));
    },
    async countEmailCodesSince(userId, sinceIso) {
      const row = db.db
        .prepare('SELECT COUNT(*) AS n FROM email_codes WHERE user_id = ? AND created_at > ?')
        .get(String(userId), String(sinceIso));
      return row ? Number(row.n) : 0;
    },
    async createAppLoginCode(code, userId, ttlSeconds = 180) {
      const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
      db.db
        .prepare('INSERT INTO app_login_codes (code, user_id, expires_at, used_at) VALUES (?, ?, ?, NULL)')
        .run(String(code), String(userId), expiresAt);
    },
    async consumeAppLoginCode(code) {
      if (!code) return null;
      const now = new Date().toISOString();
      const row = db.db
        .prepare('SELECT user_id FROM app_login_codes WHERE code = ? AND used_at IS NULL AND expires_at > ?')
        .get(String(code), now);
      if (!row) return null;
      db.db.prepare('UPDATE app_login_codes SET used_at = ? WHERE code = ?').run(now, String(code));
      return row.user_id;
    },
    async createSession(userId, days) {
      return db.createSession(userId, days);
    },
    async sessionUser(token) {
      return db.sessionUser(token);
    },
    async deleteOtherSessions(userId, keepToken) {
      if (!userId) return;
      if (keepToken) {
        db.db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(String(userId), String(keepToken));
      } else {
        db.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(String(userId));
      }
    },
    async countSignupsFromIp(ip, sinceIso) {
      if (!ip) return 0;
      const row = db.db
        .prepare('SELECT COUNT(*) AS n FROM users WHERE signup_ip = ? AND created_at > ?')
        .get(String(ip), String(sinceIso));
      return row ? Number(row.n) : 0;
    },
    async deleteSession(token) {
      db.deleteSession(token);
    },

    async listConversations(userId) {
      return db.listConversations(userId);
    },
    async getConversation(id, userId) {
      return db.getConversation(id, userId) || null;
    },
    async getConversationById(id) {
      return db.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id) || null;
    },
    async createConversation(userId, title) {
      return db.createConversation(userId, title);
    },
    async renameConversation(id, userId, title) {
      return db.renameConversation(id, userId, title);
    },
    async touchConversation(id) {
      db.touchConversation(id);
    },
    async deleteConversation(id, userId) {
      return db.deleteConversation(id, userId);
    },

    async listMessages(conversationId) {
      return db.listMessages(conversationId);
    },
    async addMessage(conversationId, msg) {
      return db.addMessage(conversationId, msg);
    },
    async updateMessage(id, patch) {
      db.updateMessage(id, patch);
    },
    async lastAssistantMessage(conversationId) {
      return db.lastAssistantMessage(conversationId) || null;
    },
    async deleteMessagesFrom(conversationId, seq) {
      db.deleteMessagesFrom(conversationId, seq);
    },

    async listUsers(opts) {
      return db.listUsers(opts);
    },
    async setUserDisabled(id, disabled) {
      db.setUserDisabled(id, disabled);
    },
    async listAllConversations(opts) {
      return db.listAllConversations(opts);
    },
    async adminStats() {
      return db.adminStats();
    },
    async getSettings() {
      return db.getSettings();
    },
    async setSettings(patch) {
      return db.setSettings(patch);
    },
    async logAiEvent(e) {
      db.logAiEvent(e);
    },
    async oldestUserMessageSince(userId, sinceIso) {
      return db.oldestUserMessageSince(userId, sinceIso);
    },
    async usageStats(opts) {
      return db.usageStats(opts);
    },
    async logVisit(v) {
      db.logVisit(v);
    },
    async listVisits(opts) {
      return db.listVisits(opts);
    },
    async visitStats(opts) {
      return db.visitStats(opts);
    },
    async logAdminLogin(entry) {
      db.logAdminLogin(entry);
    },
    async listAdminLogins(limit) {
      return db.listAdminLogins(limit);
    },
    async getUserByGoogleId(googleId) {
      return db.getUserByGoogleId(googleId);
    },
    async linkGoogleAccount(userId, googleId) {
      return db.linkGoogleAccount(userId, googleId);
    },
    async renewSession(token, days) {
      return db.renewSession(token, days);
    },
    async countMessages(conversationId) {
      return db.countMessages(conversationId);
    },
    async countConversations(userId) {
      return db.countConversations(userId);
    },
    async countUserMessagesSince(userId, sinceIso) {
      return db.countUserMessagesSince(userId, sinceIso);
    },

    async bumpDailyCounter(key, day) {
      return db.bumpDailyCounter(key, day);
    },
    async peekDailyCounter(key, day) {
      return db.peekDailyCounter(key, day);
    },
  };
}
