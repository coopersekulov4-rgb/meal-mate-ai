-- MealMate AI database schema for Supabase / PostgreSQL.
-- The server also creates these tables on startup (server/store/pgStore.js);
-- this file is provided for manual review or SQL-editor setup.

CREATE TABLE IF NOT EXISTS mm_users (
  id text PRIMARY KEY,
  email text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mm_sessions (
  token text PRIMARY KEY,
  user_id text NOT NULL REFERENCES mm_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS mm_profiles (
  user_id text PRIMARY KEY REFERENCES mm_users(id) ON DELETE CASCADE,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mm_plans (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES mm_users(id) ON DELETE CASCADE,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mm_favorites (
  user_id text NOT NULL REFERENCES mm_users(id) ON DELETE CASCADE,
  recipe_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, recipe_id)
);

CREATE TABLE IF NOT EXISTS mm_grocery_checks (
  user_id text NOT NULL REFERENCES mm_users(id) ON DELETE CASCADE,
  plan_id text NOT NULL REFERENCES mm_plans(id) ON DELETE CASCADE,
  item_key text NOT NULL,
  PRIMARY KEY (user_id, plan_id, item_key)
);

CREATE TABLE IF NOT EXISTS mm_messages (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES mm_users(id) ON DELETE CASCADE,
  role text NOT NULL,
  content text NOT NULL,
  meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mm_subscriptions (
  user_id text PRIMARY KEY REFERENCES mm_users(id) ON DELETE CASCADE,
  plan text NOT NULL DEFAULT 'free',
  status text NOT NULL DEFAULT 'inactive',
  interval text,
  stripe_customer_id text,
  stripe_subscription_id text,
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Migration for databases created before subscription cancellation state was stored.
ALTER TABLE mm_subscriptions ADD COLUMN IF NOT EXISTS cancel_at_period_end boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS mm_plans_user_created_idx ON mm_plans (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS mm_messages_user_created_idx ON mm_messages (user_id, created_at);
CREATE INDEX IF NOT EXISTS mm_sessions_expires_idx ON mm_sessions (expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS mm_subscriptions_stripe_sub_idx ON mm_subscriptions (stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS mm_subscriptions_stripe_customer_idx ON mm_subscriptions (stripe_customer_id);

-- Defense in depth for Supabase's public schema: every table is accessed only by
-- the Node server using the server-managed database connection. RLS is enabled
-- with no permissive policies, so Supabase anon/authenticated API roles cannot
-- read or write these tables directly. Tenant checks remain enforced in SQL.
ALTER TABLE mm_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE mm_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE mm_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE mm_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE mm_favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE mm_grocery_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE mm_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE mm_subscriptions ENABLE ROW LEVEL SECURITY;
