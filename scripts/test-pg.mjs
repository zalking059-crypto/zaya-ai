/**
 * Verifies the Postgres storage engine against a real Postgres engine running
 * locally (PGlite = Postgres compiled to WASM), so the schema and every query
 * are exercised before deploying to Neon.
 */
import { PGlite } from '@electric-sql/pglite';
import { createPostgresStore } from '../server/store/postgres.js';

const pg = new PGlite();
const client = { query: (text, params) => pg.query(text, params) };
const store = createPostgresStore('postgres://pglite', { client });
await store.init();

const ok = (label, cond) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`);
  if (!cond) process.exitCode = 1;
};

const user = await store.createUser({ email: 'PG@Test.Local', name: 'PG Tester', passwordHash: 'x', lang: 'ar' });
ok('create user (lowercased email)', user.email === 'pg@test.local' && !!user.id);

ok('lookup by email', (await store.getUserByEmail('pg@test.local'))?.id === user.id);
ok('duplicate email rejected', await store.getUserByEmail('pg@test.local').then(async () => {
  try { await store.createUser({ email: 'pg@test.local', name: 'Dup', passwordHash: 'x' }); return false; } catch { return true; }
}));

const session = await store.createSession(user.id);
ok('session created', !!session.token);
ok('session resolves user', (await store.sessionUser(session.token))?.id === user.id);

const updated = await store.updateUser(user.id, { theme: 'light', privacy_ack: 1, name: 'PG Tester 2' });
ok('update user', updated.theme === 'light' && Number(updated.privacy_ack) === 1 && updated.name === 'PG Tester 2');

const conv = await store.createConversation(user.id, 'First chat');
ok('conversation created', !!conv.id);
ok('conversation listed', (await store.listConversations(user.id)).length === 1);

const m1 = await store.addMessage(conv.id, { role: 'user', content: 'hello' });
const m2 = await store.addMessage(conv.id, { role: 'assistant', content: 'hi', status: 'streaming' });
ok('messages appended with increasing seq', Number(m1.seq) === 1 && Number(m2.seq) === 2);

await store.updateMessage(m2.id, { content: 'hi there', status: 'complete' });
const msgs = await store.listMessages(conv.id);
ok('message updated', msgs[1].content === 'hi there' && msgs[1].status === 'complete');

ok('last assistant found', (await store.lastAssistantMessage(conv.id))?.id === m2.id);
await store.deleteMessagesFrom(conv.id, m2.seq);
ok('messages deleted from seq', (await store.listMessages(conv.id)).length === 1);

const c1 = await store.bumpDailyCounter('escalate');
const c2 = await store.bumpDailyCounter('escalate');
ok('daily counter increments', c1 === 1 && c2 === 2 && (await store.peekDailyCounter('escalate')) === 2);

const renamed = await store.renameConversation(conv.id, user.id, 'Renamed chat');
ok('conversation renamed', renamed.title === 'Renamed chat');

ok('delete conversation', await store.deleteConversation(conv.id, user.id));
ok('conversation gone', (await store.getConversation(conv.id, user.id)) === null);

await store.deleteUser(user.id);
ok('cascade removes sessions', (await store.sessionUser(session.token)) === null);

await store.close();
console.log(process.exitCode ? '\nPostgres engine: FAILURES' : '\nPostgres engine: all checks passed');
