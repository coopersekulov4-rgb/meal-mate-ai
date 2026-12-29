import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import Stripe from 'stripe';
import {
  hashPassword, verifyPassword, newSessionToken, sessionExpiry, parseCookies,
  sessionCookie, clearCookie, validateEmail, validatePassword, SESSION_COOKIE,
} from './auth.js';
import { RECIPE_BY_ID, RECIPES, recipeCost, publicRecipe, DIETS, ALLERGENS } from './recipes.js';
import {
  normalizeProfile, computeTargets, eligibleRecipes, buildPlan, buildGroceryList,
  replaceMeal, mealFromRecipe, summarizePlan, slotsForMealsPerDay, GOALS, ACTIVITY_LEVELS,
} from './planner.js';
import { aiChat, aiConfig, isAiConfigured, planGenerationMessages, assistantMessages } from './ai.js';

export const PRICES = {
  monthly: { amount: 999, currency: 'aud', label: '$9.99 AUD / month' },
  annual: { amount: 7999, currency: 'aud', label: '$79.99 AUD / year' },
};

const FREE_LIMITS = { plansPerWeek: 1, favorites: 8, assistantPerDay: 5, mealSwaps: false };

export function createApp({ store, env = process.env, distDir, stripe: providedStripe = null }) {
  const app = express();
  let stripe = providedStripe;
  if (!stripe && env.STRIPE_SECRET_KEY) {
    try {
      stripe = new Stripe(env.STRIPE_SECRET_KEY);
    } catch (err) {
      console.error('[stripe] invalid client configuration:', err.message);
    }
  }

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', env.NODE_ENV === 'production'
      ? "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self'"
      : "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' ws: wss:");
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Reject state-changing API requests sent from a foreign browser origin.
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (!origin) return next();
    try {
      const allowed = new Set();
      if (env.APP_URL) {
        try { allowed.add(new URL(env.APP_URL).origin); } catch { /* validated below fallback */ }
      }
      if (req.headers.host) {
        allowed.add(`https://${req.headers.host}`);
        allowed.add(`http://${req.headers.host}`);
      }
      if (!allowed.has(new URL(origin).origin)) {
        return res.status(403).json({ error: 'cross_origin_blocked', message: 'Request origin is not allowed.' });
      }
    } catch {
      return res.status(403).json({ error: 'cross_origin_blocked', message: 'Request origin is not allowed.' });
    }
    next();
  });

  // ── Stripe webhook needs the raw body ───────────────────────────────
  app.post('/api/billing/webhook', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
    if (!stripe || !env.STRIPE_WEBHOOK_SECRET) return res.status(503).json({ error: 'payments_not_configured' });
    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], env.STRIPE_WEBHOOK_SECRET);
    } catch (err) {
      console.error('[stripe] webhook signature failed:', err.message);
      return res.status(400).json({ error: 'invalid_signature' });
    }
    try {
      await handleStripeEvent(store, event, stripe, env);
    } catch (err) {
      const dbDown = err?.code === 'database_unavailable' || err?.status === 503;
      console.error('[stripe] webhook handling failed:', err.message);
      return res.status(dbDown ? 503 : 500).json({ error: dbDown ? 'database_unavailable' : 'webhook_failed' });
    }
    return res.json({ received: true });
  });

  app.use(express.json({ limit: '128kb' }));
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Fail closed when a previously healthy store becomes unavailable. Health
  // remains reachable so the platform and operators can observe recovery.
  app.use('/api', (req, res, next) => {
    if (req.path === '/health') return next();
    if (store.unavailable) {
      return res.status(503).json({
        error: 'database_unavailable',
        message: 'Our database is temporarily unavailable. Please try again shortly.',
      });
    }
    next();
  });

  const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // ── Operational health ─────────────────────────────────────────────
  app.get('/api/health', ah(async (req, res) => {
    if (store.kind === 'postgres' && typeof store.ping === 'function') {
      try { await store.ping(); } catch { /* unavailable flag is set by the wrapped store */ }
    }
    const unavailable = Boolean(store.unavailable);
    const body = {
      ok: !unavailable,
      status: unavailable ? 'degraded' : 'ok',
      store: store.kind,
      database: {
        kind: store.kind,
        persistent: store.kind === 'postgres',
        available: !unavailable,
        configured: Boolean(store.databaseConfigured),
        degraded: store.kind !== 'postgres' || Boolean(store.degraded || unavailable),
        fallbackActive: Boolean(store.fallbackActive || store.kind !== 'postgres'),
        fallbackReason: store.fallbackReason || null,
      },
      billing: {
        enabled: Boolean(stripe && env.STRIPE_WEBHOOK_SECRET),
        checkoutConfigured: Boolean(stripe),
        webhookConfigured: Boolean(env.STRIPE_WEBHOOK_SECRET),
        currency: PRICES.monthly.currency,
        plans: Object.fromEntries(Object.entries(PRICES).map(([key, value]) => [key, { amount: value.amount, currency: value.currency }])),
      },
      ai: { configured: isAiConfigured },
      time: new Date().toISOString(),
    };
    res.status(unavailable ? 503 : 200).json(body);
  }));

  // ── Lightweight in-memory rate limiter ─────────────────────────────
  const hits = new Map();
  const rateLimit = (key, max, windowMs) => {
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.reset < now) { hits.set(key, { count: 1, reset: now + windowMs }); return true; }
    entry.count += 1;
    return entry.count <= max;
  };
  const clientKey = (req) => `${req.ip || req.socket?.remoteAddress || 'unknown'}`;

  const useSecureCookies = (req) => (env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : req.secure || req.headers['x-forwarded-proto'] === 'https');

  // ── Session loading ───────────────────────────────────────────────
  const optionalAuth = ah(async (req, res, next) => {
    if (req.path === '/health') return next();
    req.user = null; req.subscription = null;
    const token = parseCookies(req.headers.cookie || '')[SESSION_COOKIE];
    if (token) {
      const session = await store.getSession(token);
      if (session && new Date(session.expiresAt).getTime() > Date.now()) {
        const user = await store.findUserById(session.userId);
        if (user) {
          req.user = user;
          req.subscription = await store.getSubscription(user.id);
        }
      }
    }
    req.token = token || null;
    next();
  });
  app.use('/api', optionalAuth);

  app.get('/api/me', (req, res) => {
    res.json({
      user: req.user ? publicUser(req.user) : null,
      subscription: req.subscription || null,
      premium: req.user ? hasPremiumAccess(req.subscription) : false,
    });
  });

  const requireAuth = (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'unauthorized', message: 'Please sign in to continue.' });
    if (!rateLimit(`rl:${clientKey(req)}`, 400, 60_000)) return res.status(429).json({ error: 'rate_limited', message: 'Too many requests — please slow down.' });
    next();
  };

  const isPremium = (sub) => hasPremiumAccess(sub);

  const subscriptionView = (sub) => {
    const premium = isPremium(sub);
    return {
      plan: premium ? 'premium' : 'free',
      status: sub?.status || 'inactive',
      interval: premium ? sub.interval || 'monthly' : null,
      premium,
      currentPeriodEnd: premium ? sub.currentPeriodEnd || null : null,
      cancelAtPeriodEnd: premium ? Boolean(sub?.cancelAtPeriodEnd) : false,
      limits: premium ? null : FREE_LIMITS,
      prices: PRICES,
    };
  };

  const profileView = async (userId) => {
    const saved = await store.getProfile(userId);
    return saved ? { ...saved, targets: computeTargets(saved) } : null;
  };

  const viewPlan = async (userId, plan) => {
    const checks = await store.getGroceryChecks(userId, plan.id);
    const grocery = buildGroceryList(plan, checks);
    grocery.budget = (await store.getProfile(userId))?.weeklyBudget ?? null;
    return { ...plan, summary: summarizePlan(plan), grocery };
  };

  // ─────────────── Meta ───────────────

  app.get('/api/meta', (req, res) => {
    const cfg = aiConfig(env);
    res.json({
      ai: { configured: Boolean(cfg), model: cfg?.model || null },
      payments: { configured: Boolean(stripe && env.STRIPE_WEBHOOK_SECRET), checkout: Boolean(stripe) },
      goals: GOALS,
      activityLevels: ACTIVITY_LEVELS,
      diets: DIETS,
      allergens: ALLERGENS,
      prices: PRICES,
      freeLimits: FREE_LIMITS,
    });
  });

  // ─────────────── Auth ───────────────
  app.post('/api/auth/signup', ah(async (req, res) => {
    const { email, password, name } = req.body || {};
    if (!validateEmail(email)) return res.status(400).json({ error: 'invalid_email', message: 'Enter a valid email address.' });
    const pwError = validatePassword(password);
    if (pwError) return res.status(400).json({ error: 'invalid_password', message: pwError });
    const cleanName = String(name || '').trim().slice(0, 60) || email.split('@')[0];
    if (await store.findUserByEmail(email)) {
      return res.status(409).json({ error: 'email_taken', message: 'An account with that email already exists. Try signing in.' });
    }
    const user = await store.createUser({ email, passwordHash: await hashPassword(password), name: cleanName });
    const token = newSessionToken();
    await store.createSession({ token, userId: user.id, expiresAt: sessionExpiry() });
    res.setHeader('Set-Cookie', sessionCookie(token, { secure: useSecureCookies(req) }));
    res.status(201).json({ user: publicUser(user), profile: null, subscription: subscriptionView(null) });
  }));

  app.post('/api/auth/login', ah(async (req, res) => {
    const { email, password } = req.body || {};
    if (!rateLimit(`login:${clientKey(req)}:${String(email).toLowerCase()}`, 12, 10 * 60_000)) {
      return res.status(429).json({ error: 'rate_limited', message: 'Too many attempts. Please wait a few minutes and try again.' });
    }
    if (!validateEmail(email) || typeof password !== 'string') {
      return res.status(400).json({ error: 'invalid_input', message: 'Enter your email and password.' });
    }
    const user = await store.findUserByEmail(email);
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return res.status(401).json({ error: 'invalid_credentials', message: 'Email or password is incorrect.' });
    }
    const token = newSessionToken();
    await store.createSession({ token, userId: user.id, expiresAt: sessionExpiry() });
    res.setHeader('Set-Cookie', sessionCookie(token, { secure: useSecureCookies(req) }));
    res.json({ user: publicUser(user), profile: await profileView(user.id), subscription: subscriptionView(await store.getSubscription(user.id)) });
  }));

  app.post('/api/auth/logout', ah(async (req, res) => {
    if (req.token) await store.deleteSession(req.token);
    res.setHeader('Set-Cookie', clearCookie({ secure: useSecureCookies(req) }));
    res.json({ ok: true });
  }));

  app.get('/api/auth/me', ah(async (req, res) => {
    if (!req.user) return res.json({ user: null, profile: null, subscription: subscriptionView(null) });
    res.json({ user: publicUser(req.user), profile: await profileView(req.user.id), subscription: subscriptionView(req.subscription) });
  }));

  app.patch('/api/auth/name', requireAuth, ah(async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 60);
    if (!name) return res.status(400).json({ error: 'invalid_name', message: 'Enter your name.' });
    await store.updateUserName?.(req.user.id, name);
    res.json({ user: { ...publicUser(req.user), name } });
  }));

  // ─────────────── Profile / onboarding ───────────────
  app.put('/api/profile', requireAuth, ah(async (req, res) => {
    const profile = normalizeProfile(req.body || {});
    const saved = await store.saveProfile(req.user.id, profile);
    res.json({ profile: { ...saved, targets: computeTargets(profile) } });
  }));

  // ─────────────── Recipes ───────────────
  app.get('/api/recipes', ah(async (req, res) => {
    const favorites = req.user ? new Set(await store.listFavorites(req.user.id)) : new Set();
    const q = String(req.query.q || '').toLowerCase().trim();
    const diet = String(req.query.diet || '').toLowerCase();
    const mealType = String(req.query.mealType || '').toLowerCase();
    const maxCalories = Number(req.query.maxCalories) || null;
    const maxCost = Number(req.query.maxCost) || null;
    const favouritesOnly = req.query.favourites === '1';
    const profile = req.user ? await store.getProfile(req.user.id) : null;
    const safeForProfile = profile ? new Set(eligibleRecipes(profile).map((r) => r.id)) : null;

    let list = RECIPES.filter((r) => {
      if (mealType && r.mealType !== mealType) return false;
      if (diet && !r.dietTags.includes(diet)) return false;
      if (maxCalories && r.nutrition.calories > maxCalories) return false;
      if (maxCost && recipeCost(r) > maxCost) return false;
      if (favouritesOnly && !favorites.has(r.id)) return false;
      if (q) {
        const hay = `${r.title} ${r.description} ${r.tags.join(' ')} ${r.ingredients.map((i) => i.name).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    list = list.map((r) => ({ ...publicRecipe(r), saved: favorites.has(r.id), fitsProfile: safeForProfile ? safeForProfile.has(r.id) : true }));
    res.json({ recipes: list, total: list.length });
  }));

  app.get('/api/recipes/:id', ah(async (req, res) => {
    const recipe = RECIPE_BY_ID.get(req.params.id);
    if (!recipe) return res.status(404).json({ error: 'not_found', message: 'Recipe not found.' });
    const favorites = req.user ? await store.listFavorites(req.user.id) : [];
    res.json({ recipe: { ...recipe, costPerServing: recipeCost(recipe), saved: favorites.includes(recipe.id) } });
  }));

  app.post('/api/recipes/:id/favorite', requireAuth, ah(async (req, res) => {
    const recipe = RECIPE_BY_ID.get(req.params.id);
    if (!recipe) return res.status(404).json({ error: 'not_found', message: 'Recipe not found.' });
    const favorites = await store.listFavorites(req.user.id);
    if (favorites.includes(recipe.id)) {
      await store.removeFavorite(req.user.id, recipe.id);
      return res.json({ saved: false });
    }
    if (favorites.length >= FREE_LIMITS.favorites && !isPremium(req.subscription)) {
      return res.status(402).json({
        error: 'premium_required',
        message: `Free members can save up to ${FREE_LIMITS.favorites} recipes. Upgrade to Premium for unlimited favourites.`,
      });
    }
    await store.addFavorite(req.user.id, recipe.id);
    res.json({ saved: true });
  }));

  // ─────────────── Meal plans ───────────────
  app.get('/api/plans', requireAuth, ah(async (req, res) => {
    const plans = await store.listPlans(req.user.id);
    res.json({
      plans: plans.map((p) => ({
        id: p.id, title: p.title, weekStart: p.weekStart, createdAt: p.createdAt, source: p.source,
        summary: p.summary || summarizePlan(p),
      })),
    });
  }));

  app.get('/api/plans/current', requireAuth, ah(async (req, res) => {
    const plans = await store.listPlans(req.user.id);
    if (!plans.length) return res.json({ plan: null });
    res.json({ plan: await viewPlan(req.user.id, plans[0]) });
  }));

  app.get('/api/plans/:id', requireAuth, ah(async (req, res) => {
    const plan = await store.getPlan(req.user.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'not_found', message: 'Meal plan not found.' });
    res.json({ plan: await viewPlan(req.user.id, plan) });
  }));

  app.post('/api/plans/generate', requireAuth, ah(async (req, res) => {
    const profile = await store.getProfile(req.user.id);
    if (!profile) return res.status(400).json({ error: 'onboarding_required', message: 'Complete onboarding before generating a plan.' });

    const premium = isPremium(req.subscription);
    if (!premium) {
      const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
      const recent = await store.countPlansSince(req.user.id, weekAgo);
      if (recent >= FREE_LIMITS.plansPerWeek) {
        return res.status(402).json({
          error: 'premium_required',
          message: 'Free members get one new meal plan per week. Upgrade to Premium for unlimited plans and regenerations.',
        });
      }
    }

    const slots = slotsForMealsPerDay(profile.mealsPerDay);
    const candidates = eligibleRecipes(profile);
    let aiPicks = null; let source = 'builtin'; let rationale = null; let engineNote = null;

    if (isAiConfigured(env)) {
      const result = await aiChat(planGenerationMessages(profile, candidates.length ? candidates : RECIPES, slots), { temperature: 0.5, maxTokens: 2400 }, env);
      if (result.ok && result.data?.picks && typeof result.data.picks === 'object') {
        aiPicks = result.data.picks;
        source = 'ai';
        rationale = typeof result.data.rationale === 'string' ? result.data.rationale.slice(0, 300) : null;
      } else {
        engineNote = `AI provider unavailable (${result.reason}) — generated with the built-in planner instead.`;
      }
    }

    const plan = buildPlan({ profile, userId: req.user.id, source, aiPicks });
    plan.rationale = rationale;
    plan.engineNote = engineNote;
    await store.createPlan(plan);
    res.status(201).json({ plan: await viewPlan(req.user.id, plan) });
  }));

  app.post('/api/plans/:id/replace', requireAuth, ah(async (req, res) => {
    if (!isPremium(req.subscription)) {
      return res.status(402).json({ error: 'premium_required', message: 'Swapping individual meals is a Premium feature. Upgrade to customise every meal.' });
    }
    const plan = await store.getPlan(req.user.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'not_found', message: 'Meal plan not found.' });
    const profile = await store.getProfile(req.user.id);
    const dayIndex = Number(req.body?.dayIndex);
    const mealIndex = Number(req.body?.mealIndex);
    const mode = ['cheaper', 'high-protein', 'low-calorie', 'balanced'].includes(req.body?.mode) ? req.body.mode : 'balanced';
    const exclude = Array.isArray(req.body?.excludeRecipeIds) ? req.body.excludeRecipeIds.slice(0, 40) : [];
    const result = replaceMeal({ profile, plan, dayIndex, mealIndex, mode, excludeRecipeIds: exclude });
    if (result.error) return res.status(400).json({ error: 'replace_failed', message: result.error });
    plan.days[dayIndex].meals[mealIndex] = result.meal;
    plan.updatedAt = new Date().toISOString();
    plan.summary = summarizePlan(plan);
    await store.updatePlan(req.user.id, plan.id, { days: plan.days, summary: plan.summary, updatedAt: plan.updatedAt });
    res.json({ plan: await viewPlan(req.user.id, plan), meal: result.meal });
  }));

  app.delete('/api/plans/:id', requireAuth, ah(async (req, res) => {
    const removed = await store.deletePlan(req.user.id, req.params.id);
    if (!removed) return res.status(404).json({ error: 'not_found', message: 'Meal plan not found.' });
    res.json({ ok: true });
  }));

  // ─────────────── Grocery list ───────────────
  app.get('/api/plans/:id/grocery', requireAuth, ah(async (req, res) => {
    const plan = await store.getPlan(req.user.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'not_found', message: 'Meal plan not found.' });
    const view = await viewPlan(req.user.id, plan);
    res.json({ grocery: view.grocery });
  }));

  app.patch('/api/plans/:id/grocery/:itemKey', requireAuth, ah(async (req, res) => {
    const plan = await store.getPlan(req.user.id, req.params.id);
    if (!plan) return res.status(404).json({ error: 'not_found', message: 'Meal plan not found.' });
    const checks = await store.setGroceryCheck(req.user.id, plan.id, req.params.itemKey, Boolean(req.body?.checked));
    const grocery = buildGroceryList(plan, checks);
    grocery.budget = (await store.getProfile(req.user.id))?.weeklyBudget ?? null;
    res.json({ grocery });
  }));

  // ─────────────── AI food assistant ───────────────
  app.get('/api/assistant/messages', requireAuth, ah(async (req, res) => {
    const messages = await store.listMessages(req.user.id);
    res.json({ messages, ai: isAiConfigured(env) });
  }));

  app.post('/api/assistant', requireAuth, ah(async (req, res) => {
    const message = String(req.body?.message || '').trim().slice(0, 800);
    if (!message) return res.status(400).json({ error: 'invalid_message', message: 'Type a question or request.' });

    const premium = isPremium(req.subscription);
    if (!premium) {
      const since = new Date(Date.now() - 86400000).toISOString();
      const count = await store.countMessagesSince(req.user.id, since);
      if (count >= FREE_LIMITS.assistantPerDay) {
        return res.status(402).json({
          error: 'premium_required',
          message: 'Free members get 5 assistant messages a day. Upgrade to Premium for unlimited AI assistance.',
        });
      }
    }

    const profile = (await store.getProfile(req.user.id)) || normalizeProfile({});
    let plan = null;
    const planId = typeof req.body?.planId === 'string' ? req.body.planId : null;
    if (planId) plan = await store.getPlan(req.user.id, planId);
    if (!plan) plan = (await store.listPlans(req.user.id))[0] || null;

    const slots = slotsForMealsPerDay(profile.mealsPerDay);
    const catalogue = eligibleRecipes(profile);
    const history = (await store.listMessages(req.user.id)).slice(-10);

    const userMessage = { id: crypto.randomUUID(), userId: req.user.id, role: 'user', content: message, meta: {}, createdAt: new Date().toISOString() };
    await store.addMessage(userMessage);

    const cfg = aiConfig(env);
    if (cfg) {
      const result = await aiChat(assistantMessages({ profile, plan, catalogue: catalogue.length ? catalogue : RECIPES, history, message, slots }), { temperature: 0.6, maxTokens: 900 }, env);
      if (result.ok && typeof result.data?.reply === 'string') {
        const applied = applyAssistantAction(plan, profile, result.data.action);
        if (applied.changed && plan) {
          plan.summary = summarizePlan(plan);
          plan.updatedAt = new Date().toISOString();
          await store.updatePlan(req.user.id, plan.id, { days: plan.days, summary: plan.summary, updatedAt: plan.updatedAt });
        }
        const reply = applied.changed ? `${result.data.reply}${applied.note ? ` ${applied.note}` : ''}` : result.data.reply;
        const assistantMessage = { id: crypto.randomUUID(), userId: req.user.id, role: 'assistant', content: reply.slice(0, 2000), meta: { engine: 'ai', changedPlan: applied.changed }, createdAt: new Date().toISOString() };
        await store.addMessage(assistantMessage);
        return res.json({
          reply: assistantMessage.content, engine: 'ai', changedPlan: applied.changed,
          plan: applied.changed && plan ? await viewPlan(req.user.id, plan) : null,
          messages: await store.listMessages(req.user.id),
        });
      }
      console.warn('[assistant] AI call failed, using built-in assistant:', result.reason);
    }

    const builtin = runBuiltinAssistant({ profile, plan, slots, message, catalogue: catalogue.length ? catalogue : RECIPES });
    let applied = { changed: false, note: null };
    if (builtin.action && plan) applied = applyAssistantAction(plan, profile, builtin.action);
    if (applied.changed && plan) {
      plan.summary = summarizePlan(plan);
      plan.updatedAt = new Date().toISOString();
      await store.updatePlan(req.user.id, plan.id, { days: plan.days, summary: plan.summary, updatedAt: plan.updatedAt });
    }
    const reply = applied.changed && applied.note ? `${builtin.reply} ${applied.note}` : builtin.reply;
    const assistantMessage = { id: crypto.randomUUID(), userId: req.user.id, role: 'assistant', content: reply, meta: { engine: 'builtin', changedPlan: applied.changed }, createdAt: new Date().toISOString() };
    await store.addMessage(assistantMessage);
    res.json({
      reply, engine: 'builtin', changedPlan: applied.changed,
      plan: applied.changed && plan ? await viewPlan(req.user.id, plan) : null,
      messages: await store.listMessages(req.user.id),
    });
  }));

  app.delete('/api/assistant/messages', requireAuth, ah(async (req, res) => {
    await store.clearMessages?.(req.user.id);
    res.json({ ok: true });
  }));

  // ─────────────── Subscription & billing ───────────────
  app.get('/api/subscription', requireAuth, ah(async (req, res) => {
    res.json({ subscription: subscriptionView(req.subscription), prices: PRICES, freeLimits: FREE_LIMITS });
  }));

  app.post('/api/billing/checkout', requireAuth, ah(async (req, res) => {
    if (!stripe || !env.STRIPE_WEBHOOK_SECRET) {
      return res.status(503).json({
        error: 'payments_not_configured',
        message: 'Card payments are not connected yet. Add STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in Settings → Environment variables to enable checkout.',
      });
    }
    const interval = req.body?.interval === 'annual' ? 'annual' : 'monthly';
    const price = PRICES[interval];
    let origin;
    try {
      origin = env.APP_URL
        ? new URL(env.APP_URL).origin
        : `${req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http')}://${req.headers.host}`;
    } catch {
      return res.status(500).json({ error: 'invalid_app_url', message: 'The application URL is not configured correctly.' });
    }
    const sub = req.subscription;
    let session;
    try {
      session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        customer: sub?.stripeCustomerId || undefined,
        customer_email: sub?.stripeCustomerId ? undefined : req.user.email,
        line_items: [{
          quantity: 1,
          price_data: {
            currency: price.currency,
            unit_amount: price.amount,
            recurring: { interval: interval === 'annual' ? 'year' : 'month' },
            product_data: { name: `MealMate AI Premium (${interval === 'annual' ? 'annual' : 'monthly'})` },
          },
        }],
        client_reference_id: req.user.id,
        metadata: { userId: req.user.id, interval },
        subscription_data: { metadata: { userId: req.user.id, interval } },
        success_url: `${origin}/app/subscription?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}/app/subscription?checkout=cancelled`,
      });
    } catch (err) {
      console.error('[stripe] checkout session failed:', err.message);
      return res.status(502).json({ error: 'provider_error', message: 'Stripe could not start checkout right now. Please try again.' });
    }
    res.json({ url: session.url });
  }));

  app.get('/api/billing/confirm', requireAuth, ah(async (req, res) => {
    if (!stripe) return res.status(503).json({ error: 'payments_not_configured', message: 'Card payments are not connected yet.' });
    const sessionId = String(req.query.session_id || '');
    if (!sessionId) return res.status(400).json({ error: 'invalid_input', message: 'Missing checkout session.' });
    let session;
    let stripeSub = null;
    try {
      session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ['subscription'] });
      if (session.metadata?.userId !== req.user.id || (session.client_reference_id && session.client_reference_id !== req.user.id)) {
        return res.status(403).json({ error: 'forbidden', message: 'This checkout belongs to a different account.' });
      }
      if (session.mode && session.mode !== 'subscription') {
        return res.status(409).json({ error: 'invalid_checkout', message: 'This checkout is not a MealMate AI Premium subscription.' });
      }
      if (session.status !== 'complete') return res.status(409).json({ error: 'incomplete', message: 'Checkout is not complete yet.' });
      stripeSub = typeof session.subscription === 'object' ? session.subscription : null;
      const stripeSubId = idOf(session.subscription);
      if (!stripeSub && stripeSubId) stripeSub = await stripe.subscriptions.retrieve(stripeSubId);
    } catch (err) {
      console.error('[stripe] confirmation lookup failed:', err.message);
      return res.status(502).json({ error: 'provider_error', message: 'Stripe could not verify this checkout right now. Please try again.' });
    }
    if (!stripeSub || !ENTITLED_STATUSES.has(stripeSub.status)) {
      return res.status(409).json({ error: 'subscription_not_active', message: 'Stripe has not confirmed an active subscription for this checkout yet.' });
    }
    if (stripeSub.metadata?.userId && stripeSub.metadata.userId !== req.user.id) {
      return res.status(403).json({ error: 'forbidden', message: 'This subscription belongs to a different account.' });
    }
    if (session.payment_status && session.payment_status !== 'paid' && stripeSub.status !== 'trialing') {
      return res.status(409).json({ error: 'payment_incomplete', message: 'Payment has not completed yet.' });
    }
    const existing = await store.findSubscriptionByStripeId(stripeSub.id);
    if (existing && existing.userId !== req.user.id) {
      return res.status(409).json({ error: 'subscription_conflict', message: 'This Stripe subscription is already linked to another account.' });
    }
    const sub = await store.saveSubscription(req.user.id, {
      plan: 'premium',
      status: stripeSub.status,
      interval: subscriptionInterval(stripeSub, session.metadata?.interval),
      stripeCustomerId: idOf(session.customer) || idOf(stripeSub.customer),
      stripeSubscriptionId: stripeSub.id,
      currentPeriodEnd: subscriptionPeriodEnd(stripeSub),
      cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
    });
    res.json({ subscription: subscriptionView(sub) });
  }));

  app.post('/api/billing/cancel', requireAuth, ah(async (req, res) => {
    if (!stripe) {
      return res.status(503).json({ error: 'payments_not_configured', message: 'Card payments are not connected yet.' });
    }
    if (!req.subscription?.stripeSubscriptionId) {
      return res.status(400).json({ error: 'no_active_subscription', message: 'There is no paid Stripe subscription to cancel on this account.' });
    }
    let updated;
    try {
      updated = await stripe.subscriptions.update(req.subscription.stripeSubscriptionId, { cancel_at_period_end: true });
    } catch (err) {
      console.error('[stripe] cancel failed:', err.message);
      return res.status(502).json({ error: 'provider_error', message: 'Stripe could not update the subscription right now. Please try again.' });
    }
    const sub = await store.saveSubscription(req.user.id, {
      ...req.subscription,
      status: ENTITLED_STATUSES.has(updated.status) ? updated.status : req.subscription.status,
      interval: subscriptionInterval(updated, req.subscription.interval),
      cancelAtPeriodEnd: Boolean(updated.cancel_at_period_end),
      currentPeriodEnd: subscriptionPeriodEnd(updated) || req.subscription.currentPeriodEnd,
    });
    res.json({ subscription: subscriptionView(sub) });
  }));

  // ─────────────── Static client ───────────────
  const staticDir = distDir || path.join(process.cwd(), 'dist');
  const indexFile = path.join(staticDir, 'index.html');
  app.use(express.static(staticDir, { index: false, maxAge: '1h', setHeaders: (res, filePath) => {
    if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
  } }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'not_found', message: 'Endpoint not found.' });
    if (!fs.existsSync(indexFile)) return res.status(503).send('Client build missing. Run npm run build.');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    const template = fs.readFileSync(indexFile, 'utf8');
    res.send(template.replace('<div id="root"></div>', `<div id="root">${renderShell(req.path)}</div>`));
  });

  // ─────────────── Errors ───────────────
  app.use((req, res) => res.status(404).json({ error: 'not_found', message: 'Not found.' }));
  app.use((err, req, res, next) => {
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json', message: 'Request body was not valid JSON.' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'payload_too_large', message: 'Request body is too large.' });
    if (res.headersSent) return next(err);
    if (store.unavailable || err?.code === 'database_unavailable' || err?.status === 503) {
      console.error('[api] database unavailable:', err?.cause?.message || err?.message || err);
      return res.status(503).json({ error: 'database_unavailable', message: 'Our database is temporarily unavailable. Please try again shortly.' });
    }
    const storageCodes = new Set(['EACCES', 'EPERM', 'ENOSPC', 'EROFS', 'EDQUOT', 'EIO', 'ENOTDIR']);
    if (storageCodes.has(String(err?.code || ''))) {
      console.error('[api] storage unavailable:', err.message);
      return res.status(503).json({ error: 'storage_unavailable', message: 'Saved data is temporarily unavailable. Please try again shortly.' });
    }
    if (err?.code === '23505') {
      return res.status(409).json({ error: 'conflict', message: 'That record already exists.' });
    }
    if (String(err?.type || err?.name || '').startsWith('Stripe')) {
      console.error('[api] billing provider error:', err.message);
      return res.status(502).json({ error: 'provider_error', message: 'The payment provider could not complete this request right now.' });
    }
    console.error('[api] unhandled error:', err?.message || err);
    res.status(500).json({ error: 'server_error', message: 'Something went wrong on our side. Please try again.' });
  });

  return app;
}

// Server-rendered shell so crawlers, link previews and no-JS clients get meaningful
// HTML on public routes. The React client replaces this content once it mounts.
function renderShell(pathname) {
  const nav = '<header><a href="/"><strong>MealMate AI</strong></a> · <a href="/#features">Features</a> · <a href="/#pricing">Pricing</a> · <a href="/login">Log in</a> · <a href="/signup">Get started free</a></header>';
  if (pathname === '/') {
    return `${nav}<main>
<h1>Your entire week of eating, planned by AI.</h1>
<p>MealMate AI builds a personalised 7-day meal plan, recipes, grocery list and estimated nutrition targets around your fitness goals, food allergies, dietary preferences and weekly grocery budget.</p>
<p><a href="/signup">Sign up free</a> · <a href="/login">Log in</a></p>
<section id="features"><h2>Everything you need to eat well all week</h2>
<h3>AI meal planner</h3><p>Seven-day plans with breakfast, lunch, dinner and snacks. Every recipe includes ingredients, quantities, cooking instructions, preparation times and estimated calories, protein, carbs and fat. Regenerate the week or replace individual meals anytime.</p>
<h3>Grocery list</h3><p>Ingredients from your weekly meal plan are combined automatically, organised by grocery category and priced with estimated shopping costs so you can tick items off as you shop.</p>
<h3>Recipe library</h3><p>Search, filter and save favourite recipes across vegetarian, vegan, pescatarian, gluten-free and dairy-free diets, with full cooking instructions and nutrition estimates.</p>
<h3>AI food assistant</h3><p>Ask for cheaper meals, high-protein alternatives, recipes from ingredients you already have, or swaps for meals you don't feel like.</p></section>
<section id="pricing"><h2>Simple pricing</h2>
<p><strong>Free</strong> — limited meal plans and core features at $0.</p>
<p><strong>Premium monthly</strong> — $9.99 AUD per month for unlimited meal plans, advanced personalisation and AI assistance.</p>
<p><strong>Premium annual</strong> — $79.99 AUD per year for unlimited meal plans, advanced personalisation and AI assistance.</p>
<p><a href="/signup">Create your account</a></p></section>
<p><small>Nutrition and shopping costs are estimates only.</small></p>
</main>`;
  }
  if (pathname === '/signup') return `${nav}<main><h1>Create your account</h1><p>Start with a free personalised 7-day meal plan. Tell us your goals, diet, allergies and budget in a short onboarding.</p><p><a href="/login">Already have an account? Log in</a></p></main>`;
  if (pathname === '/login') return `${nav}<main><h1>Welcome back</h1><p>Log in to your meal plans, grocery list and assistant.</p><p><a href="/signup">New to MealMate AI? Create your account</a></p></main>`;
  return '<p>MealMate AI — your week of eating, planned by AI. Loading your workspace…</p>';
}

function hasPremiumAccess(subscription) {
  if (!subscription || subscription.plan !== 'premium') return false;
  if (!['active', 'trialing'].includes(subscription.status)) return false;
  if (!subscription.currentPeriodEnd) return true;
  return new Date(subscription.currentPeriodEnd).getTime() > Date.now();
}

function subscriptionView(sub) {
  const base = sub
    ? {
        plan: sub.plan || 'free',
        status: sub.status || 'inactive',
        interval: sub.interval || null,
        currentPeriodEnd: sub.currentPeriodEnd || null,
        cancelAtPeriodEnd: Boolean(sub.cancelAtPeriodEnd),
        updatedAt: sub.updatedAt || null,
      }
    : { plan: 'free', status: 'inactive', interval: null, currentPeriodEnd: null, cancelAtPeriodEnd: false, updatedAt: null };
  return { ...base, premium: hasPremiumAccess(base) };
}

export const ENTITLED_STATUSES = new Set(['active', 'trialing']);

export function normalizeInterval(value) {
  const normalized = String(value || '').toLowerCase();
  return ['year', 'annual', 'annually'].includes(normalized) ? 'annual' : 'monthly';
}

function subscriptionInterval(subscription, fallback) {
  return normalizeInterval(
    subscription?.metadata?.interval
    || fallback
    || subscription?.items?.data?.[0]?.price?.recurring?.interval
    || 'monthly',
  );
}

function subscriptionPeriodEnd(subscription) {
  const raw = subscription?.current_period_end
    ?? Math.max(0, ...(subscription?.items?.data || []).map((item) => Number(item?.current_period_end) || 0));
  if (!raw) return null;
  const date = new Date(Number(raw) * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function idOf(value) {
  return typeof value === 'string' ? value : value?.id || null;
}

function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt };
}

export async function handleStripeEvent(store, event, stripe) {
  const type = event.type;
  const obj = event.data?.object || {};

  if (type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded') {
    if (obj.mode && obj.mode !== 'subscription') return;
    const userId = obj.metadata?.userId || obj.client_reference_id;
    if (!userId) return;
    if (!(await store.findUserById(userId))) return;
    let stripeSub = typeof obj.subscription === 'object' ? obj.subscription : null;
    const stripeSubId = idOf(obj.subscription);
    if (!stripeSub && stripeSubId && stripe) stripeSub = await stripe.subscriptions.retrieve(stripeSubId);
    if (!stripeSub || !ENTITLED_STATUSES.has(stripeSub.status)) return;
    if (stripeSub.metadata?.userId && stripeSub.metadata.userId !== userId) return;
    if (obj.payment_status && obj.payment_status !== 'paid' && stripeSub.status !== 'trialing') return;
    const existing = await store.findSubscriptionByStripeId(stripeSub.id);
    if (existing && existing.userId !== userId) {
      console.warn('[stripe] ignored event for subscription linked to a different account');
      return;
    }
    await store.saveSubscription(userId, {
      plan: 'premium',
      status: stripeSub.status,
      interval: subscriptionInterval(stripeSub, obj.metadata?.interval),
      stripeCustomerId: idOf(obj.customer) || idOf(stripeSub.customer),
      stripeSubscriptionId: stripeSub.id,
      currentPeriodEnd: subscriptionPeriodEnd(stripeSub),
      cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
    });
    return;
  }

  if (type === 'customer.subscription.created' || type === 'customer.subscription.updated' || type === 'customer.subscription.deleted') {
    const existing = obj.id ? await store.findSubscriptionByStripeId(obj.id) : null;
    const userId = existing?.userId || obj.metadata?.userId;
    if (!userId) return;
    if (!(await store.findUserById(userId))) return;
    if (existing && existing.userId !== userId) return;
    const current = await store.getSubscription(userId);
    if (current?.stripeSubscriptionId && obj.id && current.stripeSubscriptionId !== obj.id) return;
    const inactive = type === 'customer.subscription.deleted' || obj.status === 'canceled';
    const active = !inactive && ENTITLED_STATUSES.has(obj.status);
    await store.saveSubscription(userId, {
      plan: active ? 'premium' : 'free',
      status: inactive ? 'canceled' : obj.status || 'inactive',
      interval: subscriptionInterval(obj, existing?.interval),
      stripeCustomerId: existing?.stripeCustomerId || idOf(obj.customer),
      stripeSubscriptionId: obj.id || existing?.stripeSubscriptionId,
      currentPeriodEnd: subscriptionPeriodEnd(obj) || existing?.currentPeriodEnd || null,
      cancelAtPeriodEnd: inactive ? false : Boolean(obj.cancel_at_period_end),
    });
    return;
  }

  if (['invoice.paid', 'invoice.payment_succeeded', 'invoice.payment_failed'].includes(type)) {
    const stripeSubId = idOf(obj.subscription);
    if (!stripeSubId || !stripe) return;
    const stripeSub = await stripe.subscriptions.retrieve(stripeSubId);
    const existing = await store.findSubscriptionByStripeId(stripeSub.id);
    const userId = existing?.userId || stripeSub.metadata?.userId;
    if (!userId || !(await store.findUserById(userId))) return;
    const current = await store.getSubscription(userId);
    if (current?.stripeSubscriptionId && current.stripeSubscriptionId !== stripeSub.id) return;
    const active = ENTITLED_STATUSES.has(stripeSub.status);
    await store.saveSubscription(userId, {
      plan: active ? 'premium' : 'free',
      status: stripeSub.status || (active ? 'active' : 'inactive'),
      interval: subscriptionInterval(stripeSub, existing?.interval),
      stripeCustomerId: existing?.stripeCustomerId || idOf(stripeSub.customer),
      stripeSubscriptionId: stripeSub.id,
      currentPeriodEnd: subscriptionPeriodEnd(stripeSub) || existing?.currentPeriodEnd || null,
      cancelAtPeriodEnd: active ? Boolean(stripeSub.cancel_at_period_end) : false,
    });
  }
}

function applyAssistantAction(plan, profile, action) {
  if (!plan || !action || action.type === 'none') return { changed: false, note: null };
  const eligible = eligibleRecipes(profile);
  const mode = action.mode || 'balanced';

  if (action.type === 'replace') {
    const dayIndex = Number(action.dayIndex);
    const mealIndex = Number(action.mealIndex);
    const day = plan.days[dayIndex];
    const meal = day?.meals?.[mealIndex];
    if (!meal) return { changed: false, note: null };
    let replacement = null;
    if (action.recipeId) {
      const recipe = RECIPE_BY_ID.get(action.recipeId);
      if (recipe && eligible.some((r) => r.id === recipe.id) && recipe.mealType === meal.mealType && recipe.id !== meal.recipeId) {
        replacement = mealFromRecipe(recipe, meal.slot);
      }
    }
    if (!replacement) {
      const res = replaceMeal({ profile, plan, dayIndex, mealIndex, mode });
      replacement = res.meal || null;
    }
    if (!replacement) return { changed: false, note: null };
    day.meals[mealIndex] = replacement;
    return { changed: true, note: `Updated ${day.day} ${meal.slot.toLowerCase()} to ${replacement.title}.` };
  }

  if (action.type === 'regenerate_slot') {
    const mealType = action.mealType;
    const swaps = [];
    plan.days.forEach((day, dayIndex) => {
      day.meals.forEach((meal, mealIndex) => {
        if (meal.mealType !== mealType) return;
        const res = replaceMeal({ profile, plan, dayIndex, mealIndex, mode });
        if (res.meal) { day.meals[mealIndex] = res.meal; swaps.push(res.meal.title); }
      });
    });
    return swaps.length ? { changed: true, note: `Swapped ${swaps.length} ${mealType}${swaps.length > 1 ? 's' : ''} in your plan.` } : { changed: false, note: null };
  }

  return { changed: false, note: null };
}

function runBuiltinAssistant({ profile, plan, slots, message, catalogue }) {
  const text = message.toLowerCase();
  const hasPlan = Boolean(plan);
  const planSummary = plan ? plan.days.flatMap((d, dayIndex) => d.meals.map((m, mealIndex) => ({ dayIndex, mealIndex, day: d.day, ...m }))) : [];
  const targets = plan?.targets || computeTargets(profile);
  const budget = profile.weeklyBudget;
  const weeklyCost = plan ? summarizePlan(plan).weeklyCost : null;

  const dayMatch = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].findIndex((d) => text.includes(d));
  const mealWord = ['breakfast', 'lunch', 'dinner', 'snack'].find((w) => text.includes(w));

  // Replace a specific meal
  if (/(replace|swap|change|different)/.test(text) && hasPlan && (dayMatch >= 0 || mealWord || /replace (a|the|one|this) meal/.test(text))) {
    const candidates = planSummary.filter((m) => (dayMatch < 0 || m.dayIndex === dayMatch) && (!mealWord || m.mealType === mealWord));
    const target = candidates.find((m) => m.slot.toLowerCase().includes(mealWord || '')) || candidates[0];
    if (target) {
      const mode = /cheap|budget|expensive/.test(text) ? 'cheaper' : /protein/.test(text) ? 'high-protein' : /light|fewer calorie|low calorie|less calorie/.test(text) ? 'low-calorie' : 'balanced';
      const res = replaceMeal({ profile, plan, dayIndex: target.dayIndex, mealIndex: target.mealIndex, mode });
      if (res.meal) {
        const reason = mode === 'cheaper' ? 'a more budget-friendly option' : mode === 'high-protein' ? 'a higher-protein option' : mode === 'low-calorie' ? 'a lighter option' : 'a fresh alternative';
        return {
          reply: `Done — I swapped ${target.day}'s ${target.slot.toLowerCase()} (${target.title}) for ${res.meal.title}, ${reason}. Calories are an estimate of about ${res.meal.nutrition.calories} kcal per serve.`,
          action: { type: 'replace', dayIndex: target.dayIndex, mealIndex: target.mealIndex, recipeId: res.meal.recipeId },
        };
      }
    }
  }

  // Make meals cheaper
  if (/(cheaper|cut cost|save money|lower (the )?cost|budget|expensive)/.test(text)) {
    if (!hasPlan) return { reply: `I don't have a meal plan to trim yet. Generate a plan first and I can swap in cheaper, high-value meals — my budget target for you is about $${budget} a week.`, action: { type: 'none' } };
    const swapable = ['lunch', 'dinner'].find((t) => planSummary.some((m) => m.mealType === t));
    const over = weeklyCost > budget;
    return {
      reply: `Here's how to trim costs: ${over ? `your plan is currently estimated at about $${weeklyCost.toFixed(2)} for the week, above your $${budget} target, so I've ` : `your plan is estimated at about $${weeklyCost.toFixed(2)} for the week, under your $${budget} target, and I've `}swapped your main meals for lower-cost, high-nutrition options. Cheapest staples in rotation: lentils, chickpeas, rolled oats and frozen vegetables. Costs are estimates only.`,
      action: { type: 'regenerate_slot', mealType: swapable || 'dinner', mode: 'cheaper' },
    };
  }

  // High-protein alternatives
  if (/(high[- ]protein|more protein|protein alternative|protein)/.test(text)) {
    if (!hasPlan) return { reply: `Your daily protein target is about ${targets.protein} g. Greek yoghurt, eggs, tofu, tuna, chicken and lentil bowls are the easiest ways to hit it — generate a plan and I'll prioritise those.`, action: { type: 'none' } };
    const targetMeal = planSummary.find((m) => m.mealType === mealWord) || planSummary.find((m) => m.mealType === 'dinner') || planSummary[0];
    return {
      reply: `Your target is roughly ${targets.protein} g of protein a day. High-protein picks in your library include Greek Yoghurt, Walnut & Honey Bowl, Lemon Herb Salmon, Grilled Chicken & Quinoa Power Bowl and Turmeric Tofu Scramble. I've upgraded a meal in your plan to a higher-protein option — protein values are estimates.`,
      action: { type: 'replace', dayIndex: targetMeal.dayIndex, mealIndex: targetMeal.mealIndex, mode: 'high-protein' },
    };
  }

  // Pantry / ingredients on hand
  if (/(i have|i've got|leftover|in my fridge|in my pantry|using ingredients)/.test(text)) {
    const after = text.replace(/^.*?(i have|i've got|leftover|in my fridge|in my pantry|using ingredients)/, '').split(/[,.]/)[0] || '';
    const words = after.split(/\s+/).map((w) => w.replace(/[^a-z]/g, '')).filter((w) => w.length > 2);
    const matches = catalogue
      .map((recipe) => {
        const blob = `${recipe.title} ${recipe.ingredients.map((i) => i.name).join(' ')}`.toLowerCase();
        const score = words.filter((w) => blob.includes(w)).length;
        return { recipe, score };
      })
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score || a.recipe.prepTime - b.recipe.prepTime)
      .slice(0, 3);
    if (matches.length) {
      const list = matches.map((m) => `${m.recipe.title} (${m.recipe.prepTime} min prep, ~${m.recipe.nutrition.calories} kcal, ~${m.recipe.nutrition.protein} g protein per serve)`).join('; ');
      return {
        reply: `With what you mentioned, these recipes from the library fit best: ${list}. All nutrition numbers are estimates — tap a recipe for the full method and quantities.`,
        action: { type: 'none' },
      };
    }
    return {
      reply: `Tell me the ingredients you have (for example "I have eggs, spinach, rice and chickpeas") and I'll match them to recipes in your library. Nutrition numbers are estimates.`,
      action: { type: 'none' },
    };
  }

  // Nutrition / calorie question
  if (/(calorie|macro|how much should i eat|target)/.test(text)) {
    return {
      reply: `Based on your profile (${profile.goal.replace('-', ' ')}, ${profile.activity} activity), your estimated daily target is about ${targets.calories} kcal with roughly ${targets.protein} g protein, ${targets.carbs} g carbs and ${targets.fat} g fat. These are estimates, not medical advice.${hasPlan ? ` Your current plan averages about ${summarizePlan(plan).avgCalories} kcal per day.` : ''}`,
      action: { type: 'none' },
    };
  }

  if (/(allerg|intoleran|gluten|dairy|vegan|vegetarian)/.test(text)) {
    const avoid = [...profile.allergies, ...profile.intolerances];
    return {
      reply: `Your profile is set to ${profile.diet === 'omnivore' ? 'no dietary restrictions' : profile.diet}${avoid.length ? ` and avoids: ${avoid.join(', ')}` : ' with no allergies or intolerances recorded'}. Every plan and swap is filtered against those rules before a recipe is chosen. Update them any time in your profile settings.`,
      action: { type: 'none' },
    };
  }

  if (/(hi|hello|hey|help|what can you do)/.test(text) && text.length < 40) {
    return {
      reply: `Hi ${profile ? '' : ''}there! I can swap a meal, make your week cheaper, suggest high-protein options, or match recipes to ingredients you already have. Try "make my meals cheaper" or "replace Monday dinner".`,
      action: { type: 'none' },
    };
  }

  return {
    reply: hasPlan
      ? `Here's where your plan stands: about ${summarizePlan(plan).avgCalories} kcal a day across ${plan.days.length} days, estimated weekly groceries $${summarizePlan(plan).weeklyCost.toFixed(2)} against a $${budget} budget. Ask me to replace a meal, make meals cheaper, suggest high-protein swaps, or create ideas from ingredients you already have.`
      : `Generate your first meal plan and I can start making changes for you — swapping meals, trimming cost or boosting protein. All nutrition numbers are estimates.`,
    action: { type: 'none' },
  };
}
