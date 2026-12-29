// Postgres store (used when DATABASE_URL / Supabase connection is configured).
import pg from 'pg';
import crypto from 'node:crypto';

const SCHEMA = [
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
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,
];

export function buildPoolConfig(env = process.env) {
  if (!env.DATABASE_URL) return null;
  const url = new URL(env.DATABASE_URL);
  url.searchParams.delete('sslmode');
  const cfg = { connectionString: url.toString(), max: 5 };
  if (env.SUPABASE_DB_CA_CERT) {
    cfg.ssl = { ca: env.SUPABASE_DB_CA_CERT.replace(/\\n/g, '\n'), rejectUnauthorized: true };
  } else {
    cfg.ssl = { rejectUnauthorized: false };
  }
  return cfg;
}

export async function createPgStore(pool) {
  for (const stmt of SCHEMA) await pool.query(stmt);

  const iso = (v) => (v ? new Date(v).toISOString() : null);

  return {
    kind: 'postgres',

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
        `INSERT INTO mm_subscriptions (user_id, plan, status, interval, stripe_customer_id, stripe_subscription_id, current_period_end, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now())
         ON CONFLICT (user_id) DO UPDATE SET plan = $2, status = $3, interval = $4,
           stripe_customer_id = COALESCE($5, mm_subscriptions.stripe_customer_id),
           stripe_subscription_id = COALESCE($6, mm_subscriptions.stripe_subscription_id),
           current_period_end = COALESCE($7, mm_subscriptions.current_period_end), updated_at = now()
         RETURNING *`,
        [userId, sub.plan || 'free', sub.status || 'inactive', sub.interval || null, sub.stripeCustomerId || null, sub.stripeSubscriptionId || null, sub.currentPeriodEnd || null],
      );
      return rowToSub(rows[0]);
    },
    async findSubscriptionByStripeId(stripeSubscriptionId) {
      const { rows } = await pool.query('SELECT * FROM mm_subscriptions WHERE stripe_subscription_id = $1', [stripeSubscriptionId]);
      return rows[0] ? rowToSub(rows[0]) : null;
    },
  };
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
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}
