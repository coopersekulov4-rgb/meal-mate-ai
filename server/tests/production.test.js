import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from '../app.js';
import { createJsonStore } from '../store/jsonStore.js';
import { createStore } from '../store/index.js';
import {
  PG_SCHEMA, buildPoolConfig, wrapDatabaseErrors, DatabaseUnavailableError, isDatabaseConnectionError,
} from '../store/pgStore.js';

const FUTURE_SECONDS = Math.floor(Date.now() / 1000) + 8 * 24 * 60 * 60;
const FUTURE_ISO = new Date((FUTURE_SECONDS + 60) * 1000).toISOString();
const WEBHOOK_SECRET = 'whsec_production_test_secret';

const firstCookie = (res) => {
  const raw = res.headers.get('set-cookie');
  return raw ? raw.split(';')[0] : null;
};

function makeClient(base) {
  let cookie = '';
  return async function call(method, url, body, { headers = {} } = {}) {
    const merged = { ...headers };
    if (body !== undefined && !merged['Content-Type']) merged['Content-Type'] = 'application/json';
    if (cookie) merged.Cookie = cookie;
    const res = await fetch(base + url, {
      method,
      headers: merged,
      body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
    });
    const set = firstCookie(res);
    if (set) cookie = set;
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };
}

async function startHarness(t, { env = {}, store = null, stripe = null } = {}) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mealmate-prod-'));
  const actualStore = store || createJsonStore(path.join(tmpDir, 'db.json'));
  const app = createApp({
    store: actualStore,
    env: { COOKIE_SECURE: 'false', ...env },
    distDir: path.join(tmpDir, 'dist'),
    stripe,
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '0.0.0.0', () => resolve(s));
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  });
  return { base: `http://127.0.0.1:${server.address().port}`, store: actualStore, tmpDir };
}

async function signup(call, email = 'alice@example.com', name = 'Alice') {
  const res = await call('POST', '/api/auth/signup', { email, password: 'SuperSecret123', name });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  assert.ok(res.data.user?.id, 'signup returns user id');
  return res.data.user;
}

const sampleProfile = {
  goal: 'maintain', activity: 'moderate', diet: 'vegetarian', age: 32, mealsPerDay: 3,
  weeklyBudget: 140, allergies: [], intolerances: [], favorites: ['tofu'], dislikes: ['mushrooms'],
};

function stripeSubscription(overrides = {}) {
  return {
    id: 'sub_base',
    status: 'active',
    customer: 'cus_base',
    metadata: { interval: 'monthly' },
    current_period_end: FUTURE_SECONDS,
    cancel_at_period_end: false,
    items: { data: [{ price: { recurring: { interval: 'month' } } }] },
    ...overrides,
  };
}

function signStripe(payload, secret = WEBHOOK_SECRET) {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
  return `t=${timestamp},v1=${signature}`;
}

async function sendWebhook(base, event, signature) {
  const payload = JSON.stringify(event);
  const res = await fetch(`${base}/api/billing/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'stripe-signature': signature ?? signStripe(payload) },
    body: payload,
  });
  return { status: res.status, data: await res.json() };
}

test('fallback metadata, security headers, pricing and disabled billing are explicit', async (t) => {
  const factoryDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mealmate-factory-'));
  t.after(() => fs.rm(factoryDir, { recursive: true, force: true }));
  const store = await createStore({ MEALMATE_DATA_FILE: path.join(factoryDir, 'db.json') });
  assert.equal(store.kind, 'json');
  assert.equal(store.persistent, false);
  assert.equal(store.databaseConfigured, false);
  assert.equal(store.fallbackActive, true);
  assert.equal(store.degraded, true);
  assert.equal(store.fallbackReason, 'database_not_configured');

  const { base } = await startHarness(t, { store });
  const call = makeClient(base);

  const health = await call('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.store, 'json');
  assert.equal(health.data.database.persistent, false);
  assert.equal(health.data.database.available, true);
  assert.equal(health.data.database.configured, false);
  assert.equal(health.data.database.degraded, true);
  assert.equal(health.data.database.fallbackActive, true);
  assert.equal(health.data.database.fallbackReason, 'database_not_configured');
  assert.equal(health.headers.get('cache-control'), 'no-store');
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(health.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.ok(health.headers.get('content-security-policy'));

  const meta = await call('GET', '/api/meta');
  assert.equal(meta.status, 200);
  assert.equal(meta.headers.get('cache-control'), 'no-store');
  assert.equal(meta.data.payments.configured, false);
  assert.equal(meta.data.prices.monthly.amount, 999);
  assert.equal(meta.data.prices.monthly.currency, 'aud');
  assert.equal(meta.data.prices.annual.amount, 7999);
  assert.equal(meta.data.prices.annual.currency, 'aud');

  await signup(call);
  const checkout = await call('POST', '/api/billing/checkout', { interval: 'monthly' });
  assert.equal(checkout.status, 503);
  assert.equal(checkout.data.error, 'payments_not_configured');

  const webhook = await call('POST', '/api/billing/webhook', { any: 'event' }, {
    headers: { 'stripe-signature': 't=1,v1=bad' },
  });
  assert.equal(webhook.status, 503);
  assert.equal(webhook.data.error, 'payments_not_configured');
});

test('accounts, profiles, plans, favourites, grocery checks and assistant messages are isolated per user', async (t) => {
  const { base, store } = await startHarness(t);
  const alice = makeClient(base);
  const bob = makeClient(base);
  const a = await signup(alice, 'alice@example.com', 'Alice');
  const b = await signup(bob, 'bob@example.com', 'Bob');

  assert.equal((await alice('PUT', '/api/profile', sampleProfile)).status, 200);
  const generated = await alice('POST', '/api/plans/generate');
  assert.equal(generated.status, 201, JSON.stringify(generated.data));
  const plan = generated.data.plan;
  const itemKey = plan.grocery.categories[0].items[0].key;
  assert.equal((await alice('PATCH', `/api/plans/${plan.id}/grocery/${encodeURIComponent(itemKey)}`, { checked: true })).status, 200);

  const recipes = await alice('GET', '/api/recipes');
  const recipeId = recipes.data.recipes[0].id;
  assert.equal((await alice('POST', `/api/recipes/${recipeId}/favorite`)).data.saved, true);
  const chat = await alice('POST', '/api/assistant', { message: 'Suggest a cheaper dinner', planId: plan.id });
  assert.equal(chat.status, 200, JSON.stringify(chat.data));
  assert.ok(chat.data.messages.length >= 2);

  const bobProfile = await bob('GET', '/api/auth/me');
  assert.equal(bobProfile.status, 200);
  assert.equal(bobProfile.data.profile, null);
  const bobPlans = await bob('GET', '/api/plans');
  assert.equal(bobPlans.status, 200);
  assert.deepEqual(bobPlans.data.plans, []);
  assert.equal((await bob('GET', `/api/plans/${plan.id}`)).status, 404);
  assert.equal((await bob('GET', `/api/plans/${plan.id}/grocery`)).status, 404);
  assert.equal((await bob('PATCH', `/api/plans/${plan.id}/grocery/${encodeURIComponent(itemKey)}`, { checked: true })).status, 404);
  assert.equal((await bob('DELETE', `/api/plans/${plan.id}`)).status, 404);
  const bobRecipe = await bob('GET', `/api/recipes/${recipeId}`);
  assert.equal(bobRecipe.status, 200);
  assert.equal(bobRecipe.data.recipe.saved, false);
  const bobMessages = await bob('GET', '/api/assistant/messages');
  assert.equal(bobMessages.status, 200);
  assert.deepEqual(bobMessages.data.messages, []);

  assert.equal((await alice('GET', `/api/plans/${plan.id}`)).status, 200);
  assert.equal((await store.getPlan(plan.id, b.id)), null);
  assert.equal((await store.getProfile(b.id)), null);
  assert.equal((await store.listPlans(b.id)).length, 0);
  assert.notEqual(a.id, b.id);
});

test('subscription entitlement handles active, trialing, cancellation, past_due and expiry states', async (t) => {
  const { base, store } = await startHarness(t);
  const call = makeClient(base);
  const user = await signup(call);

  const baseSub = {
    plan: 'premium', status: 'active', interval: 'monthly', stripeCustomerId: 'cus_local',
    stripeSubscriptionId: 'sub_local', currentPeriodEnd: FUTURE_ISO, cancelAtPeriodEnd: false,
  };
  await store.saveSubscription(user.id, baseSub);
  let res = await call('GET', '/api/subscription');
  assert.equal(res.status, 200);
  assert.equal(res.data.subscription.plan, 'premium');
  assert.equal(res.data.subscription.premium, true);
  assert.equal(res.data.subscription.interval, 'monthly');
  assert.equal(res.data.subscription.cancelAtPeriodEnd, false);
  assert.equal(res.data.subscription.limits, null);
  assert.equal(res.data.prices.monthly.amount, 999);
  assert.equal(res.data.prices.annual.amount, 7999);

  await store.saveSubscription(user.id, { ...baseSub, cancelAtPeriodEnd: true });
  res = await call('GET', '/api/subscription');
  assert.equal(res.data.subscription.premium, true);
  assert.equal(res.data.subscription.cancelAtPeriodEnd, true);

  await store.saveSubscription(user.id, { ...baseSub, status: 'past_due', cancelAtPeriodEnd: false });
  res = await call('GET', '/api/subscription');
  assert.equal(res.data.subscription.premium, false);
  assert.equal(res.data.subscription.plan, 'free');
  assert.ok(res.data.subscription.limits, 'free limits returned');

  await store.saveSubscription(user.id, { ...baseSub, status: 'canceled' });
  res = await call('GET', '/api/subscription');
  assert.equal(res.data.subscription.premium, false);

  await store.saveSubscription(user.id, {
    ...baseSub, status: 'active', currentPeriodEnd: new Date(Date.now() - 60_000).toISOString(),
  });
  res = await call('GET', '/api/subscription');
  assert.equal(res.data.subscription.premium, false);

  await store.saveSubscription(user.id, {
    ...baseSub, status: 'trialing', currentPeriodEnd: FUTURE_ISO, cancelAtPeriodEnd: false,
  });
  res = await call('GET', '/api/subscription');
  assert.equal(res.data.subscription.premium, true);
  assert.equal(res.data.subscription.plan, 'premium');
});

test('Stripe checkout, confirmation and cancellation validate ownership and payment state', async (t) => {
  const calls = { create: [], retrieve: [], update: [] };
  const sessions = {};
  let createError = false;
  let cancelError = false;

  const fakeStripe = {
    checkout: {
      sessions: {
        create: async (params) => {
          calls.create.push(params);
          if (createError) throw new Error('Stripe checkout unavailable');
          return { id: 'cs_new', url: 'https://checkout.stripe.test/cs_new' };
        },
        retrieve: async (sessionId) => {
          calls.retrieve.push(sessionId);
          if (sessionId === 'cs_error') throw new Error('Stripe lookup unavailable');
          const session = sessions[sessionId];
          if (!session) throw new Error('Unknown session');
          return session;
        },
      },
    },
    subscriptions: {
      update: async (id, params) => {
        calls.update.push({ id, params });
        if (cancelError) throw new Error('Stripe cancel unavailable');
        return stripeSubscription({
          id: 'sub_ok', customer: 'cus_ok', cancel_at_period_end: true,
          metadata: { userId: 'filled-below', interval: 'annual' },
          items: { data: [{ price: { recurring: { interval: 'year' } } }] },
        });
      },
    },
  };

  const { base, store } = await startHarness(t, {
    env: { STRIPE_WEBHOOK_SECRET: 'whsec_fake_test', APP_URL: 'https://mealmate.example' },
    stripe: fakeStripe,
  });
  const alice = makeClient(base);
  const bob = makeClient(base);
  const a = await signup(alice, 'alice@example.com', 'Alice');
  await signup(bob, 'bob@example.com', 'Bob');

  assert.equal((await alice('GET', '/api/meta')).data.payments.configured, true);
  assert.equal((await alice('GET', '/api/health')).data.billing.enabled, true);

  const monthly = await alice('POST', '/api/billing/checkout', { interval: 'monthly' });
  assert.equal(monthly.status, 200, JSON.stringify(monthly.data));
  assert.equal(monthly.data.url, 'https://checkout.stripe.test/cs_new');
  assert.equal(calls.create[0].line_items[0].price_data.unit_amount, 999);
  assert.equal(calls.create[0].line_items[0].price_data.currency, 'aud');
  assert.equal(calls.create[0].line_items[0].price_data.recurring.interval, 'month');
  assert.equal(calls.create[0].metadata.userId, a.id);
  assert.equal(calls.create[0].client_reference_id, a.id);
  assert.ok(calls.create[0].success_url.startsWith('https://mealmate.example/app/subscription'));

  const annual = await alice('POST', '/api/billing/checkout', { interval: 'annual' });
  assert.equal(annual.status, 200);
  assert.equal(calls.create[1].line_items[0].price_data.unit_amount, 7999);
  assert.equal(calls.create[1].line_items[0].price_data.recurring.interval, 'year');

  const crossOrigin = await alice('POST', '/api/billing/checkout', { interval: 'monthly' }, {
    headers: { Origin: 'https://evil.example' },
  });
  assert.equal(crossOrigin.status, 403);

  createError = true;
  const providerDown = await alice('POST', '/api/billing/checkout', { interval: 'monthly' });
  assert.equal(providerDown.status, 502);
  assert.equal(providerDown.data.error, 'provider_error');
  createError = false;

  sessions.cs_unpaid = {
    id: 'cs_unpaid', mode: 'subscription', status: 'complete', payment_status: 'unpaid',
    client_reference_id: a.id, metadata: { userId: a.id, interval: 'monthly' }, customer: 'cus_a',
    subscription: stripeSubscription({ id: 'sub_unpaid', metadata: { userId: a.id, interval: 'monthly' } }),
  };
  sessions.cs_wrong = {
    id: 'cs_wrong', mode: 'subscription', status: 'complete', payment_status: 'paid',
    client_reference_id: 'someone-else', metadata: { userId: 'someone-else', interval: 'monthly' },
    subscription: stripeSubscription({ id: 'sub_wrong', metadata: { userId: 'someone-else' } }),
  };
  sessions.cs_ok = {
    id: 'cs_ok', mode: 'subscription', status: 'complete', payment_status: 'paid',
    client_reference_id: a.id, metadata: { userId: a.id, interval: 'annual' }, customer: 'cus_ok',
    subscription: stripeSubscription({
      id: 'sub_ok', customer: 'cus_ok', metadata: { userId: a.id, interval: 'annual' },
      items: { data: [{ price: { recurring: { interval: 'year' } } }] },
    }),
  };

  assert.equal((await alice('GET', '/api/billing/confirm')).status, 400);
  const unpaid = await alice('GET', '/api/billing/confirm?session_id=cs_unpaid');
  assert.equal(unpaid.status, 409);
  assert.equal(unpaid.data.error, 'payment_incomplete');
  assert.equal((await alice('GET', '/api/subscription')).data.subscription.premium, false);

  const wrongOwner = await alice('GET', '/api/billing/confirm?session_id=cs_wrong');
  assert.equal(wrongOwner.status, 403);
  assert.equal(wrongOwner.data.error, 'forbidden');

  const lookupError = await alice('GET', '/api/billing/confirm?session_id=cs_error');
  assert.equal(lookupError.status, 502);
  assert.equal(lookupError.data.error, 'provider_error');

  const confirmed = await alice('GET', '/api/billing/confirm?session_id=cs_ok');
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.data));
  assert.equal(confirmed.data.subscription.premium, true);
  assert.equal(confirmed.data.subscription.interval, 'annual');
  assert.equal(confirmed.data.subscription.cancelAtPeriodEnd, false);
  assert.deepEqual(calls.retrieve, ['cs_unpaid', 'cs_wrong', 'cs_error', 'cs_ok']);
  const saved = await store.getSubscription(a.id);
  assert.equal(saved.stripeSubscriptionId, 'sub_ok');
  assert.equal(saved.stripeCustomerId, 'cus_ok');

  const bobCancel = await bob('POST', '/api/billing/cancel');
  assert.equal(bobCancel.status, 400);
  assert.equal(bobCancel.data.error, 'no_active_subscription');

  cancelError = true;
  const cancelFailure = await alice('POST', '/api/billing/cancel');
  assert.equal(cancelFailure.status, 502);
  assert.equal(cancelFailure.data.error, 'provider_error');
  let afterFailure = await alice('GET', '/api/subscription');
  assert.equal(afterFailure.data.subscription.premium, true);
  assert.equal(afterFailure.data.subscription.cancelAtPeriodEnd, false);
  cancelError = false;

  fakeStripe.subscriptions.update = async (id, params) => {
    calls.update.push({ id, params });
    return stripeSubscription({
      id: 'sub_ok', customer: 'cus_ok', cancel_at_period_end: true,
      metadata: { userId: a.id, interval: 'annual' },
      items: { data: [{ price: { recurring: { interval: 'year' } } }] },
    });
  };
  const cancelled = await alice('POST', '/api/billing/cancel');
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.data));
  assert.equal(cancelled.data.subscription.premium, true);
  assert.equal(cancelled.data.subscription.cancelAtPeriodEnd, true);
  assert.equal(calls.update.at(-1).id, 'sub_ok');
  assert.equal(calls.update.at(-1).params.cancel_at_period_end, true);
  assert.equal((await alice('GET', '/api/subscription')).data.subscription.cancelAtPeriodEnd, true);
});

test('signed Stripe webhooks drive entitlements and reject invalid, cross-account and stale events', async (t) => {
  const { base, store } = await startHarness(t, {
    env: {
      STRIPE_SECRET_KEY: 'sk_test_signature_only',
      STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      APP_URL: 'https://mealmate.example',
    },
  });
  const alice = makeClient(base);
  const bob = makeClient(base);
  const a = await signup(alice, 'alice@example.com', 'Alice');
  const b = await signup(bob, 'bob@example.com', 'Bob');

  const invalidSignature = await sendWebhook(base, {
    id: 'evt_invalid', type: 'customer.subscription.deleted', data: { object: stripeSubscription({ id: 'sub_fake' }) },
  }, `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}`);
  assert.equal(invalidSignature.status, 400);
  assert.equal(invalidSignature.data.error, 'invalid_signature');

  const checkoutEvent = (subId, userId, overrides = {}) => ({
    id: `evt_checkout_${subId}_${Date.now()}`,
    type: 'checkout.session.completed',
    data: {
      object: {
        id: `cs_${subId}`, mode: 'subscription', payment_status: 'paid',
        client_reference_id: userId, metadata: { userId, interval: 'annual' }, customer: 'cus_web',
        subscription: stripeSubscription({
          id: subId, metadata: { userId, interval: 'annual' }, ...overrides,
        }),
      },
    },
  });

  const signed = await sendWebhook(base, checkoutEvent('sub_web_1', a.id));
  assert.equal(signed.status, 200);
  let aSub = (await alice('GET', '/api/subscription')).data.subscription;
  assert.equal(aSub.premium, true);
  assert.equal(aSub.interval, 'annual');
  assert.equal(aSub.cancelAtPeriodEnd, false);
  assert.equal((await bob('GET', '/api/subscription')).data.subscription.premium, false);

  // The same Stripe subscription cannot be attached to a second account.
  const crossAccount = await sendWebhook(base, checkoutEvent('sub_web_1', b.id));
  assert.equal(crossAccount.status, 200);
  assert.equal((await alice('GET', '/api/subscription')).data.subscription.premium, true);
  assert.equal((await bob('GET', '/api/subscription')).data.subscription.premium, false);

  const pastDue = await sendWebhook(base, {
    id: 'evt_past_due',
    type: 'customer.subscription.updated',
    data: { object: stripeSubscription({ id: 'sub_web_1', status: 'past_due', metadata: { userId: a.id, interval: 'annual' } }) },
  });
  assert.equal(pastDue.status, 200);
  aSub = (await alice('GET', '/api/subscription')).data.subscription;
  assert.equal(aSub.premium, false);
  assert.equal(aSub.status, 'past_due');

  const reactivated = await sendWebhook(base, {
    id: 'evt_active',
    type: 'customer.subscription.updated',
    data: { object: stripeSubscription({ id: 'sub_web_1', status: 'active', metadata: { userId: a.id, interval: 'annual' } }) },
  });
  assert.equal(reactivated.status, 200);
  assert.equal((await alice('GET', '/api/subscription')).data.subscription.premium, true);

  const replacement = await sendWebhook(base, {
    id: 'evt_replace',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_replace', mode: 'subscription', payment_status: 'paid',
        client_reference_id: a.id, metadata: { userId: a.id, interval: 'monthly' }, customer: 'cus_web',
        subscription: stripeSubscription({ id: 'sub_web_2', metadata: { userId: a.id, interval: 'monthly' }, items: { data: [{ price: { recurring: { interval: 'month' } } }] } }),
      },
    },
  });
  assert.equal(replacement.status, 200);
  aSub = (await alice('GET', '/api/subscription')).data.subscription;
  assert.equal(aSub.premium, true);
  assert.equal(aSub.interval, 'monthly');
  assert.equal((await store.getSubscription(a.id)).stripeSubscriptionId, 'sub_web_2');

  const staleDelete = await sendWebhook(base, {
    id: 'evt_stale_delete',
    type: 'customer.subscription.deleted',
    data: { object: stripeSubscription({ id: 'sub_web_1', status: 'canceled', metadata: { userId: a.id, interval: 'annual' } }) },
  });
  assert.equal(staleDelete.status, 200);
  assert.equal((await alice('GET', '/api/subscription')).data.subscription.premium, true);

  const unpaidCheckout = await sendWebhook(base, {
    id: 'evt_unpaid',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_unpaid_web', mode: 'subscription', payment_status: 'unpaid',
        client_reference_id: a.id, metadata: { userId: a.id, interval: 'monthly' }, customer: 'cus_web',
        subscription: stripeSubscription({ id: 'sub_web_3', metadata: { userId: a.id, interval: 'monthly' } }),
      },
    },
  });
  assert.equal(unpaidCheckout.status, 200);
  assert.equal((await store.getSubscription(a.id)).stripeSubscriptionId, 'sub_web_2');
  assert.equal((await alice('GET', '/api/subscription')).data.subscription.premium, true);

  const deleted = await sendWebhook(base, {
    id: 'evt_delete_current',
    type: 'customer.subscription.deleted',
    data: { object: stripeSubscription({ id: 'sub_web_2', status: 'canceled', metadata: { userId: a.id, interval: 'monthly' } }) },
  });
  assert.equal(deleted.status, 200);
  aSub = (await alice('GET', '/api/subscription')).data.subscription;
  assert.equal(aSub.premium, false);
  assert.equal(aSub.status, 'canceled');
});

test('Postgres configuration, schema invariants and runtime outage handling fail closed safely', async (t) => {
  assert.equal(buildPoolConfig({}), null);
  assert.throws(() => buildPoolConfig({ DATABASE_URL: 'mysql://bad' }), /postgres:\/\/ or postgresql:\/\//);
  const cfg = buildPoolConfig({
    DATABASE_URL: 'postgresql://user:secret@db.example.com:5432/postgres?sslmode=require',
    SUPABASE_DB_CA_CERT: '-----BEGIN CERTIFICATE-----\\nMIIBfake\\n-----END CERTIFICATE-----',
    PGPOOL_MAX: '7',
  });
  assert.equal(cfg.max, 7);
  assert.equal(cfg.connectionTimeoutMillis, 5000);
  assert.ok(!cfg.connectionString.includes('sslmode'), 'sslmode removed in memory when strict ssl is configured');
  assert.equal(cfg.ssl.rejectUnauthorized, true);
  assert.ok(cfg.ssl.ca.includes('\n'), 'escaped PEM newlines restored');
  const localCfg = buildPoolConfig({ DATABASE_URL: 'postgres://user:secret@localhost:5432/db' });
  assert.equal(localCfg.ssl, undefined);

  const schema = PG_SCHEMA.join('\n');
  const schemaFile = await fs.readFile(new URL('../../supabase/schema.sql', import.meta.url), 'utf8');
  for (const table of ['mm_users', 'mm_sessions', 'mm_profiles', 'mm_plans', 'mm_favorites', 'mm_grocery_checks', 'mm_messages', 'mm_subscriptions']) {
    assert.ok(schema.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `server schema creates ${table}`);
    assert.ok(schema.includes(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`), `server schema enables RLS on ${table}`);
    assert.ok(schemaFile.includes(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`), `SQL schema enables RLS on ${table}`);
  }
  assert.ok(schema.includes('cancel_at_period_end') && schemaFile.includes('cancel_at_period_end'));
  assert.ok(schemaFile.includes('mm_subscriptions_stripe_sub_idx'));

  assert.equal(isDatabaseConnectionError(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' })), true);
  assert.equal(isDatabaseConnectionError(Object.assign(new Error('bad sql'), { code: '42601' })), false);

  let down = true;
  const connectionError = () => {
    const err = new Error('connect ECONNREFUSED 127.0.0.1:5432');
    err.code = 'ECONNREFUSED';
    return err;
  };
  const raw = {
    kind: 'postgres', persistent: true, databaseConfigured: true, fallback: false,
    databaseStatus: 'connected', degraded: false, fallbackActive: false,
    async getSession() { if (down) throw connectionError(); return null; },
    async ping() { if (down) throw connectionError(); return { ok: true }; },
  };
  const wrapped = wrapDatabaseErrors(raw);
  await assert.rejects(
    () => wrapped.getSession('token'),
    (err) => err instanceof DatabaseUnavailableError && err.code === 'database_unavailable' && err.status === 503,
  );
  assert.equal(wrapped.unavailable, true);
  assert.equal(wrapped.databaseStatus, 'unavailable');

  const { base } = await startHarness(t, { store: wrapped });
  const call = makeClient(base);
  const failed = await call('GET', '/api/auth/me');
  assert.equal(failed.status, 503);
  assert.equal(failed.data.error, 'database_unavailable');
  const healthDown = await call('GET', '/api/health');
  assert.equal(healthDown.status, 503);
  assert.equal(healthDown.data.ok, false);
  assert.equal(healthDown.data.status, 'degraded');
  assert.equal(healthDown.data.database.available, false);
  const blocked = await call('GET', '/api/meta');
  assert.equal(blocked.status, 503);
  assert.equal(blocked.data.error, 'database_unavailable');

  down = false;
  const healthUp = await call('GET', '/api/health');
  assert.equal(healthUp.status, 200);
  assert.equal(healthUp.data.database.available, true);
  const recovered = await call('GET', '/api/auth/me');
  assert.equal(recovered.status, 200);
  assert.equal(recovered.data.user, null);
});

test('file fallback write failures surface as database unavailable instead of false success', async (t) => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mealmate-writefail-'));
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));
  const blocker = path.join(tmpDir, 'blocker');
  await fs.writeFile(blocker, 'not a directory');
  const store = createJsonStore(path.join(blocker, 'db.json'));
  const { base } = await startHarness(t, { store });
  const call = makeClient(base);
  const signupAttempt = await call('POST', '/api/auth/signup', {
    email: 'failure@example.com', password: 'SuperSecret123', name: 'Failure Test',
  });
  assert.equal(signupAttempt.status, 503);
  assert.equal(signupAttempt.data.error, 'database_unavailable');
  const health = await call('GET', '/api/health');
  assert.equal(health.status, 503);
  assert.equal(health.data.status, 'degraded');
  assert.equal(health.data.database.fallbackActive, true);
});
