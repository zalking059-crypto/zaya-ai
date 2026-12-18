/**
 * Storage layer.
 *
 * One async repository interface, two engines:
 *   - sqlite   (node:sqlite, local dev / self-hosted, zero setup)
 *   - postgres (pg, DATABASE_URL, used on Vercel/Neon)
 *
 * Set DATABASE_URL to use Postgres. Otherwise SQLite is used (DATA_DIR).
 * Both share the same tables, columns and semantics; `?` placeholders are
 * translated to `$1..$n` for Postgres.
 */
import { createSqliteStore } from './sqlite.js';
import { createPostgresStore } from './postgres.js';

let store = null;

export async function getStore() {
  if (store) return store;
  if (process.env.DATABASE_URL) {
    store = createPostgresStore(process.env.DATABASE_URL);
  } else {
    // Production must never fall back to an ephemeral local file: hosted
    // filesystems are wiped, so data would silently disappear.
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_SQLITE !== '1') {
      throw new Error(
        'DATABASE_URL is required when NODE_ENV=production. Refusing to start with local SQLite storage.'
      );
    }
    store = createSqliteStore();
  }
  await store.init();
  return store;
}

export const engineName = () => (process.env.DATABASE_URL ? 'postgres' : 'sqlite');
