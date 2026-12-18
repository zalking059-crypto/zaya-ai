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
    async deleteUser(id) {
      db.db.prepare('DELETE FROM users WHERE id = ?').run(id);
    },

    async createSession(userId, days) {
      return db.createSession(userId, days);
    },
    async sessionUser(token) {
      return db.sessionUser(token);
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

    async bumpDailyCounter(key, day) {
      return db.bumpDailyCounter(key, day);
    },
    async peekDailyCounter(key, day) {
      return db.peekDailyCounter(key, day);
    },
  };
}
