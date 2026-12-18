import fs from 'node:fs';
import { createPostgresStore } from '../server/store/postgres.js';
const url = fs.readFileSync('/tmp/dburl.txt', 'utf8').trim();
const store = createPostgresStore(url);
await store.init();
for (const [name, fn] of [
  ['adminStats', () => store.adminStats()],
  ['getSettings', () => store.getSettings()],
  ['listAdminLogins', () => store.listAdminLogins(25)],
  ['listUsers', () => store.listUsers({ limit: 200 })],
  ['listAllConversations', () => store.listAllConversations({ limit: 5 })],
]) {
  try { const r = await fn(); console.log('OK', name, JSON.stringify(r).slice(0, 160)); }
  catch (e) { console.log('FAIL', name, e.message); }
}
await store.close?.();
