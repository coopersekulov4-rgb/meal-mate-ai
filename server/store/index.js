import path from 'node:path';
import { createJsonStore } from './jsonStore.js';
import { createPgStore, buildPoolConfig } from './pgStore.js';

export async function createStore(env = process.env) {
  const cfg = buildPoolConfig(env);
  if (cfg) {
    const pg = (await import('pg')).default;
    const pool = new pg.Pool(cfg);
    try {
      const store = await createPgStore(pool);
      console.log('[store] connected to Postgres');
      return store;
    } catch (err) {
      console.error('[store] Postgres unavailable, falling back to file store:', err.message);
    }
  }
  const file = env.MEALMATE_DATA_FILE || path.join(process.cwd(), 'data', 'db.json');
  console.log(`[store] using file store at ${file}`);
  return createJsonStore(file);
}
