import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';
import { createJsonStore } from '../store/jsonStore.js';

let server;
let base;
let tmpDir;
let cookie = '';

const getSetCookie = (res) => {
  const raw = res.headers.get('set-cookie');
  return raw ? raw.split(';')[0] : null;
};

async function call(method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = getSetCookie(res);
  if (set) cookie = set;
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, res };
}

before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mealmate-test-'));
  const store = createJsonStore(path.join(tmpDir, 'db.json'));
  const app = createApp({ store, env: { COOKIE_SECURE: 'false' }, distDir: path.join(tmpDir, 'dist') });
  await new Promise((resolve) => { server = app.listen(0, '0.0.0.0', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(tmpDir, { recursive: true, force: true });
});

test('full user journey: signup → onboarding → plan → grocery → assistant → paywall', async () => {
  const health = await call('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.store, 'json');

  const signup = await call('POST', '/api/auth/signup', { email: 'test@example.com', password: 'SuperSecret123', name: 'Tess' });
  assert.equal(signup.status, 201);
  assert.ok(cookie, 'session cookie set');
  assert.equal(signup.data.profile, null);

  // duplicate email rejected
  const dup = await call('POST', '/api/auth/signup', { email: 'test@example.com', password: 'SuperSecret123' });
  assert.equal(dup.status, 409);

  // wrong password rejected
  const bad = await call('POST', '/api/auth/login', { email: 'test@example.com', password: 'wrongpassword1' });
  assert.equal(bad.status, 401);

  // plan before onboarding rejected
  const early = await call('POST', '/api/plans/generate');
  assert.equal(early.status, 400);

  const profile = await call('PUT', '/api/profile', {
    goal: 'lose-weight', activity: 'moderate', diet: 'vegetarian', age: 32,
    mealsPerDay: 3, weeklyBudget: 110, allergies: ['peanuts'], intolerances: ['gluten'],
    favorites: ['tofu'], dislikes: ['mushrooms'],
  });
  assert.equal(profile.status, 200);
  assert.ok(profile.data.profile.targets.calories > 1000, 'targets computed');

  // vegan profile incompatible with vegetarian? no — vegetarian accepts. generate plan
  const gen = await call('POST', '/api/plans/generate');
  assert.equal(gen.status, 201, JSON.stringify(gen.data));
  const plan = gen.data.plan;
  assert.equal(plan.days.length, 7);
  assert.equal(plan.days[0].meals.length, 3);
  assert.ok(plan.grocery && plan.grocery.categories?.length > 0, 'grocery categories present');
  for (const day of plan.days) {
    for (const meal of day.meals) {
      assert.ok(meal.title && meal.recipeId, 'meal has title and recipeId');
      assert.ok(!(meal.allergens || []).includes('peanuts'), `${meal.title} must not contain allergens`);
      assert.ok(meal.dietTags.includes('vegetarian'), `${meal.title} must be vegetarian`);
      assert.ok(!/mushroom/i.test(meal.title), `${meal.title} must not use dislikes`);
    }
  }

  // free weekly plan limit
  const gen2 = await call('POST', '/api/plans/generate');
  assert.equal(gen2.status, 402);

  // free meal swap blocked
  const swap = await call('POST', `/api/plans/${plan.id}/replace`, { dayIndex: 0, mealIndex: 0, mode: 'cheaper' });
  assert.equal(swap.status, 402);

  // grocery check toggle
  const firstItem = plan.grocery.categories[0].items[0];
  const check = await call('PATCH', `/api/plans/${plan.id}/grocery/${encodeURIComponent(firstItem.key)}`, { checked: true });
  assert.equal(check.status, 200);
  const found = check.data.grocery.categories.flatMap((c) => c.items).find((i) => i.key === firstItem.key);
  assert.equal(found.checked, true);

  // recipe favourites
  const recipes = await call('GET', '/api/recipes?diet=vegan');
  assert.equal(recipes.status, 200);
  assert.ok(recipes.data.recipes.length > 0);
  assert.ok(recipes.data.recipes.every((r) => r.dietTags.includes('vegan')));
  const favId = recipes.data.recipes[0].id;
  const fav = await call('POST', `/api/recipes/${favId}/favorite`);
  assert.equal(fav.data.saved, true);
  const recipe = await call('GET', `/api/recipes/${favId}`);
  assert.equal(recipe.data.recipe.saved, true);

  // assistant works (builtin fallback when no AI key configured)
  const chat = await call('POST', '/api/assistant', { message: 'Make my dinners cheaper', planId: plan.id });
  assert.equal(chat.status, 200, JSON.stringify(chat.data));
  assert.equal(typeof chat.data.reply, 'string');
  assert.ok(chat.data.reply.length > 10);
  assert.equal(chat.data.messages.length, 2);

  // billing checkout reports missing configuration instead of faking success
  const billing = await call('POST', '/api/billing/checkout', { interval: 'monthly' });
  assert.equal(billing.status, 503);
  assert.equal(billing.data.error, 'payments_not_configured');

  // logout clears session
  const out = await call('POST', '/api/auth/logout');
  assert.equal(out.status, 200);
  const me = await call('GET', '/api/auth/me');
  assert.equal(me.data.user, null);
});
