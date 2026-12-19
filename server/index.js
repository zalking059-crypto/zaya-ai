import './env.js';
import app from './app.js';
import { getStore } from './store/index.js';

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';

const store = await getStore();

// Admin is decided by users.is_admin and nothing else. No code path promotes an
// account: not registration, not startup, not a migration. Granting admin means
// a deliberate SQL update by the owner (scripts/promote-owner.cjs does that).
const dbLabel = store.engine === 'postgres' ? 'postgres (DATABASE_URL)' : 'sqlite (data/zaya.db)';

const server = app.listen(PORT, HOST, () => {
  console.log(`\n  ZAYA AI  ·  Your Ideas. Your Intelligence.`);
  console.log(`  → http://localhost:${PORT}`);
  console.log(`  → database: ${dbLabel}`);
  console.log(`  → AI mode: ${process.env.GEMINI_API_KEY ? 'live (gemini)' : 'demo (no GEMINI_API_KEY)'}\n`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(async () => {
      try { if (store.close) await store.close(); } catch {}
      process.exit(0);
    });
  });
}
