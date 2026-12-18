/**
 * Vercel serverless entry.
 *
 * No app.listen() here: Express is exported as a request handler and Vercel
 * invokes it per request. Storage is Postgres via DATABASE_URL (Neon).
 */
import app from '../server/app.js';
import { getStore } from '../server/store/index.js';

let ready = null;

export default async function handler(req, res) {
  if (!ready) {
    ready = (async () => {
      const store = await getStore();
      await store.setAdminByEmail(process.env.ADMIN_EMAIL || 'zalking059@gmail.com', true);
      return store;
    })();
  }
  await ready;
  return app(req, res);
}
