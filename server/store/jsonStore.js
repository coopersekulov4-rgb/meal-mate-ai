// File-backed JSON store used when no Postgres DATABASE_URL is configured.
// Writes are atomic (tmp file + rename) and serialised through a promise chain.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const EMPTY = () => ({
  users: [],
  sessions: {},
  profiles: {},
  plans: [],
  favorites: [],
  groceryChecks: {},
  messages: [],
  subscriptions: {},
});

export function createJsonStore(filePath) {
  let db = EMPTY();
  let loaded = false;
  let queue = Promise.resolve();

  async function load() {
    if (loaded) return db;
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      db = { ...EMPTY(), ...JSON.parse(raw) };
    } catch (err) {
      if (err.code !== 'ENOENT') {
        console.warn('[store] could not read data file, starting fresh:', err.message);
        try { await fs.rename(filePath, `${filePath}.corrupt-${Date.now()}`); } catch {}
      }
      db = EMPTY();
      await fs.mkdir(path.dirname(filePath), { recursive: true }).catch(() => {});
    }
    loaded = true;
    return db;
  }

  function persist() {
    const snapshot = JSON.stringify(db, null, 1);
    const run = queue.then(async () => {
      const tmp = `${filePath}.${process.pid}.tmp`;
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(tmp, snapshot, 'utf8');
      await fs.rename(tmp, filePath);
    });
    queue = run.then(
      () => {
        api.unavailable = false;
        api.lastError = null;
        api.databaseStatus = 'file_fallback';
      },
      (err) => {
        api.unavailable = true;
        api.lastError = String(err?.code || 'write_failed');
        api.databaseStatus = 'unavailable';
        console.error('[store] persist failed:', err.message);
      },
    );
    return run;
  }

  const all = async () => { await load(); return db; };

  const api = {
    kind: 'json',
    persistent: false,
    fallback: true,
    fallbackActive: true,
    degraded: true,
    databaseConfigured: false,
    databaseStatus: 'file_fallback',
    fallbackReason: 'database_not_configured',
    unavailable: false,
    lastError: null,
    async ping() { return { ok: true }; },

    async findUserByEmail(email) {
      const d = await all();
      return d.users.find((u) => u.email === email.toLowerCase()) || null;
    },
    async findUserById(id) {
      const d = await all();
      return d.users.find((u) => u.id === id) || null;
    },
    async createUser({ email, passwordHash, name }) {
      const d = await all();
      const user = { id: crypto.randomUUID(), email: email.toLowerCase(), passwordHash, name, createdAt: new Date().toISOString() };
      d.users.push(user);
      await persist();
      return user;
    },

    async updateUserName(userId, name) {
      const d = await all();
      const user = d.users.find((u) => u.id === userId);
      if (!user) return null;
      user.name = name;
      await persist();
      return user;
    },

    async createSession({ token, userId, expiresAt }) {
      const d = await all();
      d.sessions[token] = { userId, expiresAt };
      await persist();
    },
    async getSession(token) {
      const d = await all();
      return d.sessions[token] || null;
    },
    async deleteSession(token) {
      const d = await all();
      delete d.sessions[token];
      await persist();
    },

    async getProfile(userId) {
      const d = await all();
      return d.profiles[userId] || null;
    },
    async saveProfile(userId, profile) {
      const d = await all();
      d.profiles[userId] = { ...profile, userId, updatedAt: new Date().toISOString() };
      await persist();
      return d.profiles[userId];
    },

    async listPlans(userId) {
      const d = await all();
      return d.plans.filter((p) => p.userId === userId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    },
    async getPlan(userId, planId) {
      const d = await all();
      return d.plans.find((p) => p.id === planId && p.userId === userId) || null;
    },
    async createPlan(plan) {
      const d = await all();
      d.plans.push(plan);
      await persist();
      return plan;
    },
    async updatePlan(userId, planId, patch) {
      const d = await all();
      const plan = d.plans.find((p) => p.id === planId && p.userId === userId);
      if (!plan) return null;
      Object.assign(plan, patch);
      await persist();
      return plan;
    },
    async deletePlan(userId, planId) {
      const d = await all();
      const before = d.plans.length;
      d.plans = d.plans.filter((p) => !(p.id === planId && p.userId === userId));
      const removed = before !== d.plans.length;
      if (removed) {
        delete d.groceryChecks[`${userId}:${planId}`];
        await persist();
      }
      return removed;
    },
    async countPlansSince(userId, sinceIso) {
      const d = await all();
      return d.plans.filter((p) => p.userId === userId && p.createdAt >= sinceIso).length;
    },

    async listFavorites(userId) {
      const d = await all();
      return d.favorites.filter((f) => f.userId === userId).map((f) => f.recipeId);
    },
    async addFavorite(userId, recipeId) {
      const d = await all();
      if (!d.favorites.some((f) => f.userId === userId && f.recipeId === recipeId)) {
        d.favorites.push({ userId, recipeId, createdAt: new Date().toISOString() });
        await persist();
      }
    },
    async removeFavorite(userId, recipeId) {
      const d = await all();
      d.favorites = d.favorites.filter((f) => !(f.userId === userId && f.recipeId === recipeId));
      await persist();
    },

    async getGroceryChecks(userId, planId) {
      const d = await all();
      return d.groceryChecks[`${userId}:${planId}`] || {};
    },
    async setGroceryCheck(userId, planId, itemKey, checked) {
      const d = await all();
      const key = `${userId}:${planId}`;
      d.groceryChecks[key] = d.groceryChecks[key] || {};
      if (checked) d.groceryChecks[key][itemKey] = true;
      else delete d.groceryChecks[key][itemKey];
      await persist();
      return d.groceryChecks[key];
    },

    async listMessages(userId) {
      const d = await all();
      return d.messages.filter((m) => m.userId === userId).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    },
    async addMessage(message) {
      const d = await all();
      d.messages.push(message);
      await persist();
      return message;
    },
    async countMessagesSince(userId, sinceIso) {
      const d = await all();
      return d.messages.filter((m) => m.userId === userId && m.role === 'user' && m.createdAt >= sinceIso).length;
    },
    async clearMessages(userId) {
      const d = await all();
      const before = d.messages.length;
      d.messages = d.messages.filter((m) => m.userId !== userId);
      if (d.messages.length !== before) await persist();
    },

    async getSubscription(userId) {
      const d = await all();
      return d.subscriptions[userId] || null;
    },
    async saveSubscription(userId, sub) {
      const d = await all();
      const previous = d.subscriptions[userId] || {};
      d.subscriptions[userId] = {
        ...previous,
        ...sub,
        userId,
        plan: sub.plan ?? previous.plan ?? 'free',
        status: sub.status ?? previous.status ?? 'inactive',
        interval: sub.interval ?? previous.interval ?? null,
        stripeCustomerId: sub.stripeCustomerId ?? previous.stripeCustomerId ?? null,
        stripeSubscriptionId: sub.stripeSubscriptionId ?? previous.stripeSubscriptionId ?? null,
        currentPeriodEnd: sub.currentPeriodEnd ?? previous.currentPeriodEnd ?? null,
        cancelAtPeriodEnd: Boolean(sub.cancelAtPeriodEnd ?? previous.cancelAtPeriodEnd ?? false),
        updatedAt: new Date().toISOString(),
      };
      await persist();
      return d.subscriptions[userId];
    },
    async findSubscriptionByStripeId(stripeSubscriptionId) {
      const d = await all();
      return Object.values(d.subscriptions).find((s) => s.stripeSubscriptionId === stripeSubscriptionId) || null;
    },
  };
  return api;
}
