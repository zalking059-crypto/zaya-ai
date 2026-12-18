import './env.js';
import app from './app.js';
import { getStore } from './store/index.js';

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';

const store = await getStore();

// The owner account is the only admin. Set server-side; there is no UI path.
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'zalking059@gmail.com';
await store.setAdminByEmail(ADMIN_EMAIL, true);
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
