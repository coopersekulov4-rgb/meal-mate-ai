// Postgres store (used when DATABASE_URL / Supabase connection is configured).
import pg from 'pg';
import crypto from 'node:crypto';

export const PG_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS mm_users (
     id text PRIMARY KEY,
     email text UNIQUE NOT NULL,
     password_hash text NOT NULL,
     name text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS mm_sessions (
     token text PRIMARY KEY,
     user_id text NOT NULL REFERENCES mm_users(id) ON DELETE CASCADE,
     expires_at timestamptz NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS mm_profiles (
     user_id text PRIMARY KEY REFERENCES mm_users(id) ON DELETE CASCADE,
     data jsonb NOT NULL,
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS mm_plans (
     id text PRIMARY KEY,
     user_id text NOT NULL REFERENCES mm_users(id) ON DELETE CASCADE,
     data jsonb NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS mm_favorites (
     user_id text NOT NULL REFERENCES mm_users(id) ON DELETE CASCADE,
     recipe_id text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (user_id, recipe_id)
   )`,
  `CREATE TABLE IF NOT EXISTS mm_grocery_checks (
     user_id text NOT NULL REFERENCES mm_users(id) ON DELETE CASCADE,
     plan_id text NOT NULL REFERENCES mm_plans(id) ON DELETE CASCADE,
     item_key text NOT NULL,
     PRIMARY KEY (user_id, plan_id, item_key)
   )`,
  `CREATE TABLE IF NOT EXISTS mm_messages (
     id text PRIMARY KEY,
     user_id text NOT NULL REFERENCES mm_users(id) ON DELETE CASCADE,
     role text NOT NULL,
     content text NOT NULL,
     meta jsonb,
     created_at timestamptz NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS mm_subscriptions (
     user_id text PRIMARY KEY REFERENCES mm_users(id) ON DELETE CASCADE,
     plan text NOT NULL DEFAULT 'free',
     status text NOT NULL DEFAULT 'inactive',
     interval text,
     stripe_customer_id text,
     stripe_subscription_id text,
     current_period_end timestamptz,
     cancel_at_period_end boolean NOT NULL DEFAULT false,
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,
  `ALTER TABLE mm_subscriptions ADD COLUMN IF NOT EXISTS cancel_at_period_end boolean NOT NULL DEFAULT false`,
  `CREATE INDEX IF NOT EXISTS mm_plans_user_created_idx ON mm_plans (user_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS mm_messages_user_created_idx ON mm_messages (user_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS mm_sessions_expires_idx ON mm_sessions (expires_at)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS mm_subscriptions_stripe_sub_idx ON mm_subscriptions (stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS mm_subscriptions_stripe_customer_idx ON mm_subscriptions (stripe_customer_id)`,
  // Defense in depth: the API connects as the table owner and scopes every
  // query by user_id. RLS with no policies blocks direct anon/authenticated
  // Supabase REST access to these tables.
  ...[
    'mm_users', 'mm_sessions', 'mm_profiles', 'mm_plans',
    'mm_favorites', 'mm_grocery_checks', 'mm_messages', 'mm_subscriptions',
  ].map((table) => `ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`),
];

export function buildPoolConfig(env = process.env) {
  if (!env.DATABASE_URL) return null;
  const url = new URL(env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL must be a postgres:// or postgresql:// connection URL');
  }
  url.searchParams.delete('sslmode');
  const positive = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };
  const cfg = {
    connectionString: url.toString(),
    max: positive(env.PGPOOL_MAX, 5),
    connectionTimeoutMillis: positive(env.PG_CONNECT_TIMEOUT_MS, 5000),
    idleTimeoutMillis: 30_000,
    query_timeout: positive(env.PG_QUERY_TIMEOUT_MS, 15_000),
    application_name: 'mealmate-ai',
  };
  const ca = env.SUPABASE_DB_CA_CERT?.replace(/\\n/g, '\n');
  if (ca) cfg.ssl = { ca, rejectUnauthorized: true };
  else if (!['localhost', '127.0.0.1', '::1'].includes(url.hostname)) cfg.ssl = { rejectUnauthorized: true };
  return cfg;
}

const CONNECTION_ERROR_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'EPIPE',
  'EHOSTUNREACH', 'ENETUNREACH', 'CONNECTION_ENDED',
  '57P01', '57P02', '57P03', '53300', '53400',
  '28P01', '28000', '3D000',
]);

const CONNECTION_ERROR_MESSAGE = /connection terminated|connection timeout|timeout expired|client has encountered a connection error|not queryable/i;

export function isDatabaseConnectionError(err) {
  if (!err) return false;
  if (isDatabaseConnectionError.cache?.has(err)) return isDatabaseConnectionError.cache.get(err);
  const code = String(err.code || '');
  const result = code.startsWith('08') || CONNECTION_ERROR_CODES.has(code) || CONNECTION_ERROR_MESSAGE.test(String(err.message || ''));
  return result;
}

export class DatabaseUnavailableError extends Error {
  constructor(cause) {
    super('The database is temporarily unavailable.');
    this.name = 'DatabaseUnavailableError';
    this.code = 'database_unavailable';
    this.status = 503;
    this.cause = cause;
  }
}

export function wrapDatabaseErrors(raw) {
  const wrapped = { unavailable: false, lastError: null };
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'function') { wrapped[key] = value; continue; }
    wrapped[key] = async (...args) => {
      try {
        const result = await value.apply(raw, args);
        wrapped.unavailable = false;
        wrapped.lastError = null;
        wrapped.databaseStatus = 'connected';
        return result;
      } catch (err) {
        if (isDatabaseConnectionError(err)) {
          wrapped.unavailable = true;
          wrapped.lastError = String(err.code || 'connection_error');
          wrapped.databaseStatus = 'unavailable';
          throw new DatabaseUnavailableError(err);
        }
        throw err;
      }
    };
  }
  return wrapped;
}

export async function createPgStore(pool) {
  if (typeof pool.on === 'function') {
    pool.on('error', (err) => console.error('[store] idle Postgres client error:', err?.message || err));
  }
  for (const stmt of PG_SCHEMA) await pool.query(stmt);

  const iso = (v) => (v ? new Date(v).toISOString() : null);

  const raw = {
    kind: 'postgres',
    persistent: true,
    databaseConfigured: true,
    fallback: false,
    databaseStatus: 'connected',
    async ping() { await pool.query('SELECT 1'); },
    async close() { await pool.end(); },

    async findUserByEmail(email) {
      const { rows } = await pool.query('SELECT * FROM mm_users WHERE email = $1', [email.toLowerCase()]);
      return rows[0] ? { id: rows[0].id, email: rows[0].email, passwordHash: rows[0].password_hash, name: rows[0].name, createdAt: iso(rows[0].created_at) } : null;
    },
    async findUserById(id) {
      const { rows } = await pool.query('SELECT * FROM mm_users WHERE id = $1', [id]);
      return rows[0] ? { id: rows[0].id, email: rows[0].email, passwordHash: rows[0].password_hash, name: rows[0].name, createdAt: iso(rows[0].created_at) } : null;
    },
    async createUser({ email, passwordHash, name }) {
      const id = crypto.randomUUID();
      const { rows } = await pool.query(
        'INSERT INTO mm_users (id, email, password_hash, name) VALUES ($1, $2, $3, $4) RETURNING created_at',
        [id, email.toLowerCase(), passwordHash, name],
      );
      return { id, email: email.toLowerCase(), passwordHash, name, createdAt: iso(rows[0].created_at) };
    },

    async updateUserName(userId, name) {
      await pool.query('UPDATE mm_users SET name = $2 WHERE id = $1', [userId, name]);
      const { rows } = await pool.query('SELECT * FROM mm_users WHERE id = $1', [userId]);
      return rows[0] ? { id: rows[0].id, email: rows[0].email, passwordHash: rows[0].password_hash, name: rows[0].name, createdAt: iso(rows[0].created_at) } : null;
    },

    async createSession({ token, userId, expiresAt }) {
      await pool.query('INSERT INTO mm_sessions (token, user_id, expires_at) VALUES ($1, $2, $3)', [token, userId, expiresAt]);
    },
    async getSession(token) {
      const { rows } = await pool.query('SELECT user_id, expires_at FROM mm_sessions WHERE token = $1', [token]);
      return rows[0] ? { userId: rows[0].user_id, expiresAt: iso(rows[0].expires_at) } : null;
    },
    async deleteSession(token) {
      await pool.query('DELETE FROM mm_sessions WHERE token = $1', [token]);
    },

    async getProfile(userId) {
      const { rows } = await pool.query('SELECT data, updated_at FROM mm_profiles WHERE user_id = $1', [userId]);
      return rows[0] ? { ...rows[0].data, userId, updatedAt: iso(rows[0].updated_at) } : null;
    },
    async saveProfile(userId, profile) {
      const { rows } = await pool.query(
        `INSERT INTO mm_profiles (user_id, data, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (user_id) DO UPDATE SET data = $2, updated_at = now() RETURNING data, updated_at`,
        [userId, JSON.stringify(profile)],
      );
      return { ...rows[0].data, userId, updatedAt: iso(rows[0].updated_at) };
    },

    async listPlans(userId) {
      const { rows } = await pool.query('SELECT data FROM mm_plans WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
      return rows.map((r) => r.data);
    },
    async getPlan(userId, planId) {
      const { rows } = await pool.query('SELECT data FROM mm_plans WHERE user_id = $1 AND id = $2', [userId, planId]);
      return rows[0] ? rows[0].data : null;
    },
    async createPlan(plan) {
      await pool.query('INSERT INTO mm_plans (id, user_id, data) VALUES ($1, $2, $3)', [plan.id, plan.userId, JSON.stringify(plan)]);
      return plan;
    },
    async updatePlan(userId, planId, patch) {
      const existing = await this.getPlan(userId, planId);
      if (!existing) return null;
      const next = { ...existing, ...patch };
      await pool.query('UPDATE mm_plans SET data = $3 WHERE user_id = $1 AND id = $2', [userId, planId, JSON.stringify(next)]);
      return next;
    },
    async deletePlan(userId, planId) {
      const { rowCount } = await pool.query('DELETE FROM mm_plans WHERE user_id = $1 AND id = $2', [userId, planId]);
      await pool.query('DELETE FROM mm_grocery_checks WHERE user_id = $1 AND plan_id = $2', [userId, planId]);
      return rowCount > 0;
    },
    async countPlansSince(userId, sinceIso) {
      const { rows } = await pool.query('SELECT count(*)::int AS n FROM mm_plans WHERE user_id = $1 AND created_at >= $2', [userId, sinceIso]);
      return rows[0].n;
    },

    async listFavorites(userId) {
      const { rows } = await pool.query('SELECT recipe_id FROM mm_favorites WHERE user_id = $1', [userId]);
      return rows.map((r) => r.recipe_id);
    },
    async addFavorite(userId, recipeId) {
      await pool.query('INSERT INTO mm_favorites (user_id, recipe_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, recipeId]);
    },
    async removeFavorite(userId, recipeId) {
      await pool.query('DELETE FROM mm_favorites WHERE user_id = $1 AND recipe_id = $2', [userId, recipeId]);
    },

    async getGroceryChecks(userId, planId) {
      const { rows } = await pool.query('SELECT item_key FROM mm_grocery_checks WHERE user_id = $1 AND plan_id = $2', [userId, planId]);
      return Object.fromEntries(rows.map((r) => [r.item_key, true]));
    },
    async setGroceryCheck(userId, planId, itemKey, checked) {
      if (checked) {
        await pool.query('INSERT INTO mm_grocery_checks (user_id, plan_id, item_key) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [userId, planId, itemKey]);
      } else {
        await pool.query('DELETE FROM mm_grocery_checks WHERE user_id = $1 AND plan_id = $2 AND item_key = $3', [userId, planId, itemKey]);
      }
      return this.getGroceryChecks(userId, planId);
    },

    async listMessages(userId) {
      const { rows } = await pool.query('SELECT id, role, content, meta, created_at FROM mm_messages WHERE user_id = $1 ORDER BY created_at ASC LIMIT 60', [userId]);
      return rows.map((r) => ({ id: r.id, userId, role: r.role, content: r.content, meta: r.meta || {}, createdAt: iso(r.created_at) }));
    },
    async addMessage(message) {
      await pool.query(
        'INSERT INTO mm_messages (id, user_id, role, content, meta) VALUES ($1, $2, $3, $4, $5)',
        [message.id, message.userId, message.role, message.content, JSON.stringify(message.meta || {})],
      );
      return message;
    },
    async countMessagesSince(userId, sinceIso) {
      const { rows } = await pool.query("SELECT count(*)::int AS n FROM mm_messages WHERE user_id = $1 AND role = 'user' AND created_at >= $2", [userId, sinceIso]);
      return rows[0].n;
    },
    async clearMessages(userId) {
      await pool.query('DELETE FROM mm_messages WHERE user_id = $1', [userId]);
    },

    async getSubscription(userId) {
      const { rows } = await pool.query('SELECT * FROM mm_subscriptions WHERE user_id = $1', [userId]);
      return rows[0] ? rowToSub(rows[0]) : null;
    },
    async saveSubscription(userId, sub) {
      const { rows } = await pool.query(
        `INSERT INTO mm_subscriptions (user_id, plan, status, interval, stripe_customer_id, stripe_subscription_id, current_period_end, cancel_at_period_end, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
         ON CONFLICT (user_id) DO UPDATE SET plan = $2, status = $3,
           interval = COALESCE($4, mm_subscriptions.interval),
           stripe_customer_id = COALESCE($5, mm_subscriptions.stripe_customer_id),
           stripe_subscription_id = COALESCE($6, mm_subscriptions.stripe_subscription_id),
           current_period_end = COALESCE($7, mm_subscriptions.current_period_end),
           cancel_at_period_end = COALESCE($8, mm_subscriptions.cancel_at_period_end), updated_at = now()
         RETURNING *`,
        [userId, sub.plan || 'free', sub.status || 'inactive', sub.interval || null, sub.stripeCustomerId || null, sub.stripeSubscriptionId || null, sub.currentPeriodEnd || null, sub.cancelAtPeriodEnd ?? null],
      );
      return rowToSub(rows[0]);
    },
    async findSubscriptionByStripeId(stripeSubscriptionId) {
      const { rows } = await pool.query('SELECT * FROM mm_subscriptions WHERE stripe_subscription_id = $1', [stripeSubscriptionId]);
      return rows[0] ? rowToSub(rows[0]) : null;
    },
  };
  return wrapDatabaseErrors(raw);
}

function rowToSub(row) {
  return {
    userId: row.user_id,
    plan: row.plan,
    status: row.status,
    interval: row.interval,
    stripeCustomerId: row.stripe_customer_id,
    stripeSubscriptionId: row.stripe_subscription_id,
    currentPeriodEnd: row.current_period_end ? new Date(row.current_period_end).toISOString() : null,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}
