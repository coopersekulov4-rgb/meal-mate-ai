import path from 'node:path';
import { createJsonStore } from './jsonStore.js';
import { createPgStore, buildPoolConfig } from './pgStore.js';

function applyFallbackMetadata(store, { configured, reason }) {
  Object.assign(store, {
    persistent: false,
    databaseConfigured: configured,
    fallbackActive: true,
    degraded: true,
    databaseStatus: configured ? 'unavailable' : 'not_configured',
    fallbackReason: reason,
  });
  return store;
}

export async function createStore(env = process.env) {
  const file = env.MEALMATE_DATA_FILE || path.join(process.cwd(), 'data', 'db.json');
  let cfg = null;
  let configError = null;
  try {
    cfg = buildPoolConfig(env);
  } catch (err) {
    configError = err;
    console.error('[store] invalid DATABASE_URL configuration, using file store:', err.message);
  }

  if (cfg) {
    let pool = null;
    try {
      const pg = (await import('pg')).default;
      pool = new pg.Pool(cfg);
      const store = await createPgStore(pool);
      console.log('[store] connected to Postgres');
      return store;
    } catch (err) {
      console.error('[store] Postgres unavailable, falling back to file store:', err.message);
      if (pool) await pool.end().catch(() => {});
      const fallback = createJsonStore(file);
      console.log(`[store] using degraded file fallback at ${file}`);
      return applyFallbackMetadata(fallback, { configured: true, reason: 'database_unavailable' });
    }
  }

  const fallback = createJsonStore(file);
  console.log(`[store] using file store at ${file}`);
  return applyFallbackMetadata(fallback, {
    configured: false,
    reason: configError ? 'invalid_database_configuration' : 'database_not_configured',
  });
}
