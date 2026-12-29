// Built-in meal-planning engine, nutrition targets and grocery aggregation.
// All nutrition numbers are ESTIMATES per serving. This engine requires no external API.
import crypto from 'node:crypto';
import { RECIPES, GROCERY_CATEGORIES } from './recipes.js';

export const GOALS = [
  { id: 'lose-weight', label: 'Lose weight' },
  { id: 'build-muscle', label: 'Build muscle' },
  { id: 'maintain', label: 'Maintain & tone' },
  { id: 'eat-healthier', label: 'Eat healthier' },
  { id: 'more-energy', label: 'More energy & focus' },
];
export const ACTIVITY_LEVELS = [
  { id: 'sedentary', label: 'Sedentary (little exercise)' },
  { id: 'light', label: 'Light (1–2 workouts a week)' },
  { id: 'moderate', label: 'Moderate (3–4 workouts a week)' },
  { id: 'active', label: 'Active (5+ workouts a week)' },
  { id: 'athlete', label: 'Athlete (daily training)' },
];
const MEAT_WORDS = ['chicken', 'beef', 'turkey', 'pork', 'lamb', 'mince', 'steak', 'sirloin', 'prosciutto', 'ham', 'bacon'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const roundQty = (n) => Math.round(n * 10) / 10;
const roundMoney = (n) => Math.round(n * 100) / 100;
const rawRecipeCost = (recipe) => recipe.ingredients.reduce((sum, i) => sum + (Number(i.cost) || 0), 0) / (recipe.servings || 1);

export function slotsForMealsPerDay(n) {
  const count = Math.min(5, Math.max(2, Number(n) || 3));
  if (count === 2) return [{ label: 'Lunch', mealType: 'lunch' }, { label: 'Dinner', mealType: 'dinner' }];
  if (count === 3) return [
    { label: 'Breakfast', mealType: 'breakfast' }, { label: 'Lunch', mealType: 'lunch' }, { label: 'Dinner', mealType: 'dinner' },
  ];
  return [
    { label: 'Breakfast', mealType: 'breakfast' }, { label: 'Lunch', mealType: 'lunch' }, { label: 'Dinner', mealType: 'dinner' },
    { label: 'Snack', mealType: 'snack' },
    ...(count === 5 ? [{ label: 'Snack', mealType: 'snack' }] : []),
  ];
}

export function normalizeProfile(input = {}) {
  const num = (v, fallback, min, max) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  const list = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
    .map((s) => String(s).trim().toLowerCase()).filter(Boolean).slice(0, 40);
  const goal = GOALS.some((g) => g.id === input.goal) ? input.goal : 'eat-healthier';
  const activity = ACTIVITY_LEVELS.some((a) => a.id === input.activity) ? input.activity : 'moderate';
  const diet = ['omnivore', 'vegetarian', 'vegan', 'pescatarian', 'gluten-free', 'dairy-free'].includes(input.diet) ? input.diet : 'omnivore';
  return {
    goal,
    activity,
    diet,
    age: num(input.age, 30, 13, 100),
    mealsPerDay: num(input.mealsPerDay, 3, 2, 5),
    weeklyBudget: num(input.weeklyBudget, 120, 20, 1000),
    allergies: list(input.allergies),
    intolerances: list(input.intolerances),
    favorites: list(input.favorites),
    dislikes: list(input.dislikes),
  };
}

export function computeTargets(profile) {
  const base = { sedentary: 1750, light: 1950, moderate: 2150, active: 2350, athlete: 2550 }[profile.activity] || 2150;
  let calories = base;
  if (profile.age >= 50) calories -= 120;
  else if (profile.age <= 25) calories += 80;
  const goalDelta = { 'lose-weight': -450, 'build-muscle': 300, maintain: 0, 'eat-healthier': 0, 'more-energy': -50 }[profile.goal] || 0;
  calories = Math.round((calories + goalDelta) / 10) * 10;
  const protein = { 'lose-weight': 125, 'build-muscle': 150, maintain: 115, 'eat-healthier': 105, 'more-energy': 110 }[profile.goal] || 110;
  const fat = Math.round((calories * 0.28) / 9);
  const carbs = Math.max(60, Math.round((calories - protein * 4 - fat * 9) / 4));
  return { calories, protein, carbs, fat };
}

function containsMeat(recipe) {
  const text = `${recipe.title} ${recipe.ingredients.map((i) => i.name).join(' ')}`.toLowerCase();
  return MEAT_WORDS.some((w) => text.includes(w));
}

export function allergyTerms(profile) {
  const terms = new Set([...profile.allergies, ...profile.intolerances]);
  const out = new Set();
  for (const t of terms) {
    if (['gluten', 'dairy', 'egg', 'nuts', 'peanuts', 'soy', 'sesame', 'fish', 'shellfish'].includes(t)) out.add(t);
    else if (['nut', 'tree nuts', 'almond', 'walnut'].includes(t)) out.add('nuts');
    else if (['peanut'].includes(t)) out.add('peanuts');
    else if (['wheat', 'coeliac', 'celiac'].includes(t)) out.add('gluten');
    else if (['lactose', 'milk'].includes(t)) out.add('dairy');
    else if (['seafood', 'prawn', 'prawns', 'shrimp', 'crustacean'].includes(t)) out.add('shellfish');
  }
  return out;
}

export function eligibleRecipes(profile, { ignoreDislikes = false, recipes = RECIPES } = {}) {
  const terms = allergyTerms(profile);
  const dislikes = profile.dislikes;
  return recipes.filter((recipe) => {
    if (recipe.allergens.some((a) => terms.has(a))) return false;
    if (profile.diet === 'vegetarian' && !(recipe.dietTags.includes('vegetarian') || recipe.dietTags.includes('vegan'))) return false;
    if (profile.diet === 'vegan' && !recipe.dietTags.includes('vegan')) return false;
    if (profile.diet === 'pescatarian' && containsMeat(recipe)) return false;
    if (profile.diet === 'gluten-free' && !recipe.dietTags.includes('gluten-free')) return false;
    if (profile.diet === 'dairy-free' && !recipe.dietTags.includes('dairy-free')) return false;
    if (!ignoreDislikes && dislikes.length) {
      const text = `${recipe.title} ${recipe.ingredients.map((i) => i.name).join(' ')}`.toLowerCase();
      if (dislikes.some((d) => d.length > 2 && text.includes(d))) return false;
    }
    return true;
  });
}

// Ingredients keep full precision per serving so weekly + grocery totals stay consistent.
export function mealFromRecipe(recipe, slot) {
  return {
    id: crypto.randomUUID(),
    slot,
    recipeId: recipe.id,
    title: recipe.title,
    image: recipe.image,
    description: recipe.description,
    mealType: recipe.mealType,
    prepTime: recipe.prepTime,
    cookTime: recipe.cookTime,
    servings: 1,
    nutrition: recipe.nutrition,
    dietTags: recipe.dietTags,
    allergens: recipe.allergens,
    ingredients: recipe.ingredients.map((i) => ({
      name: i.name,
      qty: i.qty / (recipe.servings || 1),
      unit: i.unit,
      category: i.category,
      cost: (Number(i.cost) || 0) / (recipe.servings || 1),
    })),
    steps: recipe.steps,
    costPerServing: roundMoney(rawRecipeCost(recipe)),
  };
}

function matchesFavorite(recipe, favorites) {
  const text = `${recipe.title} ${recipe.ingredients.map((i) => i.name).join(' ')}`.toLowerCase();
  return favorites.some((f) => f.length > 2 && (text.includes(f) || f.includes(recipe.title.toLowerCase())));
}

export function scoreRecipe(recipe, { profile, targets, slotCalories, usedIds = [], usage, favorites = [], mode = 'balanced' }) {
  const cost = rawRecipeCost(recipe);
  let score = 50;
  const calories = recipe.nutrition.calories;
  score -= Math.abs(calories - slotCalories) / 18;
  if (profile.goal === 'build-muscle') score += recipe.nutrition.protein * 0.45;
  if (profile.goal === 'lose-weight') score += recipe.nutrition.protein * 0.25 - Math.max(0, calories - slotCalories) / 12;
  if (profile.goal === 'more-energy') score += recipe.nutrition.carbs * 0.12;
  if (recipe.tags.includes('budget')) score += 6;
  const affordable = cost <= Math.max(4, (profile.weeklyBudget / (profile.mealsPerDay * 7)) * 1.35);
  if (affordable) score += 5;
  if (matchesFavorite(recipe, favorites)) score += 14;
  if (usedIds.includes(recipe.id)) score -= 45;
  if (usage?.get(recipe.id)) score -= usage.get(recipe.id) * 40;
  if (mode === 'cheaper') score -= cost * 22;
  if (mode === 'high-protein') score += recipe.nutrition.protein * 0.9;
  if (mode === 'low-calorie') score -= calories / 12;
  return score;
}

// Pick from the top-ranked candidates with a score-weighted random draw so repeated
// generations produce different weeks while still respecting goals and budget.
function pickRanked(pool, context, { excludeIds = new Set(), randomize = true } = {}) {
  const usable = pool.filter((r) => !excludeIds.has(r.id));
  if (!usable.length) return null;
  const ranked = usable
    .map((recipe) => ({ recipe, score: scoreRecipe(recipe, context) + (randomize ? Math.random() * 2.5 : 0) }))
    .sort((a, b) => b.score - a.score);
  if (!randomize || ranked.length === 1) return ranked[0].recipe;
  const top = ranked.slice(0, Math.min(3, ranked.length));
  const best = top[0].score;
  const weights = top.map((c) => Math.exp((c.score - best) / 7));
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = Math.random() * total;
  for (let i = 0; i < top.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return top[i].recipe;
  }
  return top[0].recipe;
}

function slotWeights(slots) {
  const base = { breakfast: 26, lunch: 30, dinner: 34, snack: 12 };
  return slots.map((s) => base[s.mealType] || 25);
}

// Calorie budget for every meal slot, normalised across the slots the user actually eats.
export function slotTargets(slots, targets) {
  const weights = slotWeights(slots);
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  return weights.map((w) => Math.round((targets.calories * w) / sum));
}

function localIsoDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function buildPlan({ profile, userId, startDate = new Date(), source = 'builtin', aiPicks = null }) {
  const targets = computeTargets(profile);
  const slots = slotsForMealsPerDay(profile.mealsPerDay);
  const perSlotCalories = slotTargets(slots, targets);
  const eligible = eligibleRecipes(profile);
  // Safety/diet-safe fallback when a meal type has no liked options.
  const relaxed = eligibleRecipes(profile, { ignoreDislikes: true });
  const safeById = new Map(relaxed.map((r) => [r.id, r]));
  const favoriteIds = new Set(eligible.filter((r) => matchesFavorite(r, profile.favorites)).map((r) => r.id));

  const usage = new Map();
  const days = [];
  const weekStart = new Date(startDate);
  weekStart.setHours(0, 0, 0, 0);

  for (let d = 0; d < 7; d++) {
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + d);
    const meals = [];
    const dayIds = [];
    let dayHasFavorite = false;

    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s];
      const slotCalories = perSlotCalories[s];
      const likedPool = eligible.filter((r) => r.mealType === slot.mealType);
      const safePool = (likedPool.length ? likedPool : relaxed.filter((r) => r.mealType === slot.mealType));

      let chosen = null;
      const aiId = aiPicks?.[d + 1]?.[slot.mealType];
      const aiIds = Array.isArray(aiId) ? aiId : aiId ? [aiId] : null;
      if (aiIds) {
        const snackIndex = slots.slice(0, s).filter((x) => x.mealType === 'snack').length;
        const wanted = aiIds[snackIndex] || aiIds[0];
        const candidate = safeById.get(wanted);
        // Only accept AI picks that exist, match the slot and are diet/allergy safe.
        if (candidate && candidate.mealType === slot.mealType && !dayIds.includes(candidate.id) && !usedInSlot(meals, candidate.id)) {
          chosen = candidate;
        }
      }

      const context = {
        profile,
        targets,
        slotCalories,
        usage,
        usedIds: [dayIds[dayIds.length - 1], dayIds[dayIds.length - 2]].filter(Boolean),
        favorites: profile.favorites,
      };

      if (!chosen) {
        // First three days: showcase a favourite if the plan hasn't used one yet.
        if (favoriteIds.size && d < 3 && !dayHasFavorite) {
          const favPool = safePool.filter((r) => favoriteIds.has(r.id));
          if (favPool.length) chosen = pickRanked(favPool, context, { excludeIds: new Set(dayIds) });
        }
        if (!chosen) {
          // Prefer recipes not yet used in this plan; only repeat when the pool is exhausted.
          const unused = safePool.filter((r) => !usage.get(r.id) && !dayIds.includes(r.id));
          const noDayDupes = safePool.filter((r) => !dayIds.includes(r.id));
          const pool = unused.length ? unused : noDayDupes.length ? noDayDupes : safePool;
          chosen = pickRanked(pool, context, { excludeIds: new Set(dayIds) });
        }
      }
      if (!chosen) continue;
      usage.set(chosen.id, (usage.get(chosen.id) || 0) + 1);
      dayIds.push(chosen.id);
      if (favoriteIds.has(chosen.id)) dayHasFavorite = true;
      meals.push(mealFromRecipe(chosen, slot.label));
    }

    days.push({ day: DAY_NAMES[date.getDay()], date: localIsoDate(date), meals });
  }

  const plan = {
    id: crypto.randomUUID(),
    userId,
    title: `Week of ${weekStart.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}`,
    weekStart: localIsoDate(weekStart),
    createdAt: new Date().toISOString(),
    source,
    targets,
    days,
  };
  plan.summary = summarizePlan(plan);
  return plan;
}

function usedInSlot(meals, recipeId) {
  return meals.some((m) => m.recipeId === recipeId);
}

export function summarizePlan(plan) {
  const meals = plan.days.flatMap((d) => d.meals);
  // Sum full-precision ingredient costs so this matches the grocery list total.
  const weeklyCost = roundMoney(meals.reduce(
    (sum, m) => sum + m.ingredients.reduce((s, i) => s + (Number(i.cost) || 0), 0),
    0,
  ));
  const avgCalories = meals.length
    ? Math.round(plan.days.reduce((sum, d) => sum + d.meals.reduce((s, m) => s + m.nutrition.calories, 0), 0) / plan.days.length)
    : 0;
  return {
    mealCount: meals.length,
    weeklyCost,
    avgCalories,
    avgProtein: meals.length ? Math.round(plan.days.reduce((sum, d) => sum + d.meals.reduce((s, m) => s + m.nutrition.protein, 0), 0) / plan.days.length) : 0,
    uniqueRecipes: new Set(meals.map((m) => m.recipeId)).size,
  };
}

export function replaceMeal({ profile, plan, dayIndex, mealIndex, mode = 'balanced', excludeRecipeIds = [] }) {
  const day = plan.days[dayIndex];
  if (!day) return { error: 'Day not found' };
  const meal = day.meals[mealIndex];
  if (!meal) return { error: 'Meal not found' };
  const targets = plan.targets || computeTargets(profile);
  const slotList = slotsForMealsPerDay(profile.mealsPerDay);
  const slotIndex = slotList.findIndex((s) => s.mealType === meal.mealType);
  const slot = slotList[slotIndex] || { label: meal.slot, mealType: meal.mealType };
  const allSlotTargets = slotTargets(slotList, targets);
  const slotCalories = allSlotTargets[slotIndex >= 0 ? slotIndex : 0] || Math.round(targets.calories / slotList.length);

  const liked = eligibleRecipes(profile).filter((r) => r.mealType === meal.mealType);
  const safe = eligibleRecipes(profile, { ignoreDislikes: true }).filter((r) => r.mealType === meal.mealType);
  const basePool = liked.length ? liked : safe;
  const excluded = new Set([meal.recipeId, ...excludeRecipeIds]);
  const used = new Map();
  for (const d of plan.days) {
    for (const m of d.meals) {
      if (m === meal) continue; // the meal being replaced doesn't count as used
      used.set(m.recipeId, (used.get(m.recipeId) || 0) + 1);
    }
  }
  const context = {
    profile, targets, slotCalories, usage: used,
    usedIds: day.meals.filter((m) => m !== meal).map((m) => m.recipeId),
    favorites: profile.favorites, mode,
  };
  const unused = basePool.filter((r) => !excluded.has(r.id) && !used.get(r.id));
  const anyAlt = basePool.filter((r) => !excluded.has(r.id));
  const pool = unused.length ? unused : anyAlt.length ? anyAlt : basePool.filter((r) => r.id !== meal.recipeId);
  const next = pickRanked(pool, context, { randomize: mode === 'balanced' });
  if (!next) return { error: 'No alternative meals available for your dietary profile' };
  const replacement = mealFromRecipe(next, slot.label);
  return { meal: replacement, recipe: next };
}

// ─────────────── Grocery aggregation ───────────────
// Units are grouped into mass, volume and discrete count families so e.g. tsp/tbsp/ml
// for the same ingredient merge into one line with a sensible display unit.
const UNIT_TABLE = {
  g: { family: 'mass', factor: 1 },
  kg: { family: 'mass', factor: 1000 },
  ml: { family: 'volume', factor: 1 },
  l: { family: 'volume', factor: 1000 },
  tsp: { family: 'volume', factor: 5 },
  tbsp: { family: 'volume', factor: 20 },
  cup: { family: 'volume', factor: 250 },
};

function normalizeUnit(unit) {
  const u = String(unit || '').trim().toLowerCase();
  if (UNIT_TABLE[u]) return UNIT_TABLE[u];
  return { family: `count:${u || 'each'}`, factor: 1 };
}

function tidyQty(n) {
  const abs = Math.abs(n);
  if (abs >= 100) return Math.round(n);
  if (abs >= 10) return Math.round(n * 10) / 10;
  return Math.round(n * 100) / 100;
}

function displayQuantity(baseQty, unitInfo, fallbackUnit) {
  if (unitInfo.family === 'mass') {
    return baseQty >= 1000
      ? { qty: tidyQty(baseQty / 1000), unit: 'kg' }
      : { qty: tidyQty(baseQty), unit: 'g' };
  }
  if (unitInfo.family === 'volume') {
    return baseQty >= 1000
      ? { qty: tidyQty(baseQty / 1000), unit: 'L' }
      : { qty: tidyQty(baseQty), unit: 'ml' };
  }
  return { qty: tidyQty(baseQty), unit: fallbackUnit };
}

function itemKey(name, family) {
  return `${slug(name)}-${crypto.createHash('sha1').update(`${name}|${family}`).digest('hex').slice(0, 8)}`;
}

export function buildGroceryList(plan, checks = {}) {
  const map = new Map();
  for (const day of plan.days) {
    for (const meal of day.meals) {
      for (const ing of meal.ingredients) {
        if (!ing || !ing.name) continue;
        const name = String(ing.name).trim().replace(/\s+/g, ' ');
        const nameNorm = name.toLowerCase();
        const unitInfo = normalizeUnit(ing.unit);
        const mergeId = `${nameNorm}|${unitInfo.family}`;
        const category = GROCERY_CATEGORIES.includes(ing.category) ? ing.category : 'Other';
        if (!map.has(mergeId)) {
          map.set(mergeId, {
            key: itemKey(name, unitInfo.family),
            name,
            unit: ing.unit,
            qty: 0,
            costRaw: 0,
            categoryCounts: new Map(),
            occurrences: 0,
            unitInfo,
          });
        }
        const item = map.get(mergeId);
        item.qty += (Number(ing.qty) || 0) * unitInfo.factor;
        item.costRaw += Number(ing.cost) || 0;
        item.categoryCounts.set(category, (item.categoryCounts.get(category) || 0) + 1);
        item.occurrences += 1;
      }
    }
  }

  let rawTotal = 0;
  const items = [...map.values()].map((item) => {
    // Majority category, deterministic tie-break by grocery aisle order.
    const category = [...item.categoryCounts.entries()]
      .sort((a, b) => b[1] - a[1] || GROCERY_CATEGORIES.indexOf(a[0]) - GROCERY_CATEGORIES.indexOf(b[0]))[0][0];
    const { qty, unit } = displayQuantity(item.qty, item.unitInfo, item.unit);
    rawTotal += item.costRaw;
    return {
      key: item.key,
      name: item.name,
      unit,
      qty,
      cost: roundMoney(item.costRaw),
      category,
      occurrences: item.occurrences,
      checked: Boolean(checks[item.key]),
    };
  });

  const grouped = GROCERY_CATEGORIES
    .map((category) => ({ category, items: items.filter((i) => i.category === category).sort((a, b) => a.name.localeCompare(b.name)) }))
    .filter((g) => g.items.length);
  return {
    planId: plan.id,
    categories: grouped,
    itemCount: items.length,
    checkedCount: items.filter((i) => i.checked).length,
    totalCost: roundMoney(rawTotal),
    budget: null,
  };
}

export function slug(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
