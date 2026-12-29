import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';
import { createJsonStore } from '../store/jsonStore.js';
import { normalizeProfile, computeTargets, eligibleRecipes, buildPlan, buildGroceryList, replaceMeal } from '../planner.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const profileInput = (overrides = {}) => ({
  goal: 'maintain', activity: 'moderate', diet: 'omnivore', age: 30,
  mealsPerDay: 3, weeklyBudget: 150, allergies: [], intolerances: [], favorites: [], dislikes: [],
  ...overrides,
});

test('plan covers 7 real weekdays with realistic meals, ingredients and estimates', () => {
  const profile = normalizeProfile(profileInput({ mealsPerDay: 4 }));
  const start = new Date(2026, 11, 30); // Wednesday
  const plan = buildPlan({ profile, userId: 'u1', startDate: start });

  assert.equal(plan.days.length, 7);
  for (const [i, day] of plan.days.entries()) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    assert.equal(day.day, WEEKDAYS[date.getDay()], 'day label matches real weekday');
    assert.equal(day.date, `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`);
    assert.equal(day.meals.length, 4, '4 meal slots per day');
    // no recipe repeated within the same day
    assert.equal(new Set(day.meals.map((m) => m.recipeId)).size, day.meals.length);
    for (const meal of day.meals) {
      assert.ok(meal.title && meal.ingredients.length > 0);
      assert.ok(Array.isArray(meal.instructions) && meal.instructions.length > 0);
      assert.ok(meal.prepTime >= 0 && meal.cookTime >= 0);
      assert.ok(meal.nutrition.calories > 0 && meal.nutrition.protein >= 0 && meal.nutrition.carbs >= 0 && meal.nutrition.fat >= 0);
      for (const ing of meal.ingredients) {
        assert.ok(ing.name && ing.qty > 0 && ing.unit, 'ingredient has name, positive qty and unit');
      }
    }
  }
  assert.ok(plan.summary.uniqueRecipes >= 14, `expects strong variety, got ${plan.summary.uniqueRecipes}`);
  assert.ok(plan.summary.weeklyCost > 0);
});

test('meal generation is varied across regenerations', () => {
  const profile = normalizeProfile(profileInput());
  const signatures = new Set();
  for (let i = 0; i < 6; i++) {
    const plan = buildPlan({ profile, userId: 'u1' });
    signatures.add(plan.days.flatMap((d) => d.meals.map((m) => m.recipeId)).join(','));
  }
  assert.ok(signatures.size >= 3, `expected varied plans, got ${signatures.size} distinct`);
});

test('diet, allergy and intolerance filters are enforced', () => {
  const profile = normalizeProfile(profileInput({
    diet: 'vegan', allergies: ['peanuts', 'nuts'], intolerances: ['gluten'], dislikes: ['mushroom'],
  }));
  const eligible = eligibleRecipes(profile);
  assert.ok(eligible.length >= 8);
  for (const r of eligible) assert.ok(r.dietTags.includes('vegan'));
  const plan = buildPlan({ profile, userId: 'u1' });
  for (const day of plan.days) {
    for (const meal of day.meals) {
      const recipe = eligible.find((r) => r.id === meal.recipeId);
      assert.ok(recipe, `${meal.title} must be eligible for profile`);
      assert.ok(!recipe.allergens.includes('peanuts'));
      assert.ok(!recipe.allergens.includes('nuts'));
      assert.ok(!recipe.allergens.includes('gluten'));
    }
  }
});

test('AI picks that violate diet or slot type are rejected', () => {
  const profile = normalizeProfile(profileInput({ diet: 'vegan' }));
  const plan = buildPlan({ profile, userId: 'u1', source: 'ai', aiPicks: { 1: { breakfast: 'steak-dinner', lunch: 'nonexistent', dinner: 'beef-burger' } } });
  assert.equal(plan.days.length, 7);
  for (const meal of plan.days[0].meals) {
    const recipe = eligibleRecipes(profile).find((r) => r.id === meal.recipeId);
    assert.ok(recipe, 'fallback recipe is diet-safe');
  }
});

test('replaceMeal swaps to a different compatible recipe in the same slot', () => {
  const profile = normalizeProfile(profileInput({ diet: 'vegetarian', mealsPerDay: 3 }));
  const plan = buildPlan({ profile, userId: 'u1' });
  const original = plan.days[0].meals[0];
  const res = replaceMeal({ profile, plan, dayIndex: 0, mealIndex: 0 });
  assert.ok(res.meal, res.error || 'replacement returned');
  assert.notEqual(res.meal.recipeId, original.recipeId);
  assert.equal(res.meal.mealType, original.mealType);
  assert.equal(res.meal.slot, original.slot);
  assert.ok(eligibleRecipes(profile).some((r) => r.id === res.meal.recipeId));
});

test('grocery list merges units, keeps unique keys and matches weekly cost', () => {
  const plan = {
    id: 'p1',
    days: [{
      day: 'Monday', date: '2026-12-28',
      meals: [
        { ingredients: [
          { name: 'Olive oil', qty: 1, unit: 'tbsp', cost: 0.2, category: 'Pantry' },
          { name: 'Rolled oats', qty: 50, unit: 'g', cost: 0.15, category: 'Pantry' },
          { name: 'Milk', qty: 100, unit: 'ml', cost: 0.12, category: 'Dairy & Eggs' },
        ] },
        { ingredients: [
          { name: 'Olive oil', qty: 2, unit: 'tsp', cost: 0.1, category: 'Pantry' },
          { name: 'Rolled oats', qty: 0.2, unit: 'kg', cost: 0.5, category: 'Pantry' },
          { name: 'Milk', qty: 0.2, unit: 'L', cost: 0.25, category: 'Dairy & Eggs' },
        ] },
        { ingredients: [
          { name: 'Soy sauce', qty: 1, unit: 'tbsp', cost: 0.08, category: 'Pantry' },
          { name: 'Soy-sauce', qty: 1, unit: 'each', cost: 0.05, category: 'Pantry' },
        ] },
      ],
    }],
  };
  const grocery = buildGroceryList(plan);
  const items = grocery.categories.flatMap((c) => c.items);
  const keys = items.map((i) => i.key);
  assert.equal(new Set(keys).size, keys.length, 'keys must be unique');
  const oil = items.find((i) => i.name === 'Olive oil');
  assert.deepEqual({ qty: oil.qty, unit: oil.unit }, { qty: 30, unit: 'ml' });
  const oats = items.find((i) => i.name === 'Rolled oats');
  assert.deepEqual({ qty: oats.qty, unit: oats.unit }, { qty: 250, unit: 'g' });
  const milk = items.find((i) => i.name === 'Milk');
  assert.deepEqual({ qty: milk.qty, unit: milk.unit }, { qty: 300, unit: 'ml' });
  assert.equal(items.filter((i) => i.name.toLowerCase().startsWith('soy')).length, 2, 'mass item and count item stay separate');
  assert.ok(Math.abs(grocery.totalCost - 1.45) < 1e-9, `grocery cost ${grocery.totalCost}`);

  const fullPlan = buildPlan({ profile: normalizeProfile(profileInput({ mealsPerDay: 5 })), userId: 'u1' });
  const fullGrocery = buildGroceryList(fullPlan);
  assert.ok(Math.abs(fullGrocery.totalCost - fullPlan.summary.weeklyCost) < 0.011,
    `grocery total ${fullGrocery.totalCost} vs plan ${fullPlan.summary.weeklyCost}`);
  const checked = buildGroceryList(fullPlan, { [fullGrocery.categories[0].items[0].key]: true });
  assert.equal(checked.checkedCount, 1);
});

test('file store updates display name and clears assistant messages', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mealmate-store-'));
  try {
    const store = createJsonStore(path.join(dir, 'db.json'));
    const user = await store.createUser({ email: 'a@b.co', passwordHash: 'hash', name: 'Ann' });
    const updated = await store.updateUserName(user.id, 'Anna');
    assert.equal(updated.name, 'Anna');
    assert.equal((await store.findUserById(user.id)).name, 'Anna');
    if (typeof store.addMessage === 'function') {
      await store.addMessage({ userId: user.id, role: 'user', content: 'hello', meta: null });
      assert.ok((await store.getMessages(user.id, 50)).length >= 1);
    }
    await store.clearMessages(user.id);
    if (typeof store.getMessages === 'function') {
      assert.equal((await store.getMessages(user.id, 50)).length, 0);
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('server returns meaningful HTML shell for public routes', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mealmate-shell-'));
  const distDir = path.join(dir, 'dist');
  await fs.mkdir(distDir, { recursive: true });
  await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="/assets/app.js"></script></body></html>');
  const store = createJsonStore(path.join(dir, 'db.json'));
  const app = createApp({ store, env: { COOKIE_SECURE: 'false' }, distDir });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    const homeHtml = await home.text();
    assert.match(homeHtml, /Your entire week of eating, planned by AI\./);
    assert.match(homeHtml, /Sign up free/);
    assert.match(homeHtml, /9\.99 AUD/);
    assert.match(homeHtml, /<script type="module" src="\/assets\/app\.js"><\/script>/, 'client bundle still loads');

    const signup = await (await fetch(`${base}/signup`)).text();
    assert.match(signup, /Create your account/);
    const login = await (await fetch(`${base}/login`)).text();
    assert.match(login, /Welcome back/);
    const appRoute = await (await fetch(`${base}/app/dashboard`)).text();
    assert.match(appRoute, /MealMate AI/);

    const missingApi = await fetch(`${base}/api/unknown`);
    assert.equal(missingApi.status, 404);
    assert.equal((await missingApi.json()).error, 'not_found');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  }
});
