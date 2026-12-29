// Deterministic meal-planning engine, nutrition targets and grocery aggregation.
// All nutrition numbers are ESTIMATES per serving.
import crypto from 'node:crypto';
import { RECIPES, recipeCost, GROCERY_CATEGORIES } from './recipes.js';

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
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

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

export function mealFromRecipe(recipe, slot) {
  const { costPerServing, ...rest } = { ...recipe, costPerServing: recipeCost(recipe) };
  return {
    id: crypto.randomUUID(),
    slot,
    recipeId: rest.id,
    title: rest.title,
    image: rest.image,
    description: rest.description,
    mealType: rest.mealType,
    prepTime: rest.prepTime,
    cookTime: rest.cookTime,
    servings: 1,
    nutrition: rest.nutrition,
    dietTags: rest.dietTags,
    allergens: rest.allergens,
    ingredients: rest.ingredients.map((i) => ({
      name: i.name, qty: roundQty(i.qty / recipe.servings), unit: i.unit, category: i.category,
      cost: roundMoney(i.cost / recipe.servings),
    })),
    steps: rest.steps,
    costPerServing,
  };
}

const roundQty = (n) => Math.round(n * 10) / 10;
const roundMoney = (n) => Math.round(n * 100) / 100;

export function scoreRecipe(recipe, { profile, targets, slotCalories, usedIds = [], favorites = [], mode = 'balanced' }) {
  const cost = recipeCost(recipe);
  let score = 50;
  const calories = recipe.nutrition.calories;
  score -= Math.abs(calories - slotCalories) / 18;
  if (profile.goal === 'build-muscle') score += recipe.nutrition.protein * 0.45;
  if (profile.goal === 'lose-weight') score += recipe.nutrition.protein * 0.25 - Math.max(0, calories - slotCalories) / 12;
  if (recipe.tags.includes('budget')) score += 6;
  const affordable = cost <= Math.max(4, (profile.weeklyBudget / (profile.mealsPerDay * 7)) * 1.35);
  if (affordable) score += 5;
  if (favorites.some((f) => recipe.title.toLowerCase().includes(f) || f.includes(recipe.title.toLowerCase()))) score += 14;
  if (usedIds.includes(recipe.id)) score -= 45;
  if (mode === 'cheaper') score -= cost * 14;
  if (mode === 'high-protein') score += recipe.nutrition.protein * 0.9;
  if (mode === 'low-calorie') score -= calories / 20;
  return score;
}

function pickForSlot(candidates, context, excludeIds = new Set()) {
  const pool = candidates.filter((r) => !excludeIds.has(r.id));
  const list = pool.length ? pool : candidates.filter((r) => !context.usedIds.includes(r.id));
  const usable = list.length ? list : candidates;
  if (!usable.length) return null;
  const ranked = usable
    .map((recipe) => ({ recipe, score: scoreRecipe(recipe, context) + Math.random() * 3 }))
    .sort((a, b) => b.score - a.score);
  return ranked[0].recipe;
}

function slotTargets(slots, targets) {
  const weights = { breakfast: 0.26, lunch: 0.3, dinner: 0.34, snack: 0.12 };
  const totals = slots.map((s) => weights[s.mealType] || 0.25);
  const sum = totals.reduce((a, b) => a + b, 0) || 1;
  return slots.map((s, i) => Math.round((targets.calories * (weights[s.mealType] || 0.25)) / Math.max(0.25, sum / 1) ));
}

export function buildPlan({ profile, userId, startDate = new Date(), source = 'builtin', aiPicks = null }) {
  const targets = computeTargets(profile);
  const slots = slotsForMealsPerDay(profile.mealsPerDay);
  const eligible = eligibleRecipes(profile);
  const relaxed = eligibleRecipes(profile, { ignoreDislikes: true });
  const favoriteIds = new Set(
    eligible.filter((r) => profile.favorites.some((f) => f.length > 2 && `${r.title} ${r.ingredients.map((i) => i.name).join(' ')}`.toLowerCase().includes(f))).map((r) => r.id),
  );

  const days = [];
  const weekStart = new Date(startDate);
  weekStart.setHours(0, 0, 0, 0);

  for (let d = 0; d < 7; d++) {
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + d);
    const meals = [];
    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s];
      const slotCalories = Math.round((targets.calories * ({ breakfast: 0.26, lunch: 0.3, dinner: 0.34, snack: 0.12 }[slot.mealType] || 0.25)) / (profile.mealsPerDay >= 4 && slot.mealType === 'snack' ? (slots.filter((x) => x.mealType === 'snack').length) : 1));
      let pool = eligible.filter((r) => r.mealType === slot.mealType);
      if (!pool.length) pool = relaxed.filter((r) => r.mealType === slot.mealType);
      let chosen = null;
      const aiId = aiPicks?.[d + 1]?.[slot.mealType];
      const aiIds = Array.isArray(aiPicks?.[d + 1]?.[slot.mealType]) ? aiPicks[d + 1][slot.mealType] : aiId ? [aiId, aiId] : null;
      if (aiIds) {
        const snackIndex = slots.slice(0, s).filter((x) => x.mealType === 'snack').length;
        const wanted = aiIds[snackIndex] || aiIds[0];
        chosen = pool.find((r) => r.id === wanted) || null;
      }
      if (!chosen) {
        const recent = meals.slice(-2).map((m) => m.recipeId);
        const context = {
          profile, targets, slotCalories, usedIds: [...recent, ...days.flatMap((dd) => dd.meals.map((m) => m.recipeId))],
          favorites: profile.favorites,
        };
        if (favoriteIds.size && d < 3 && recent.every((id) => !favoriteIds.has(id))) {
          const favPool = pool.filter((r) => favoriteIds.has(r.id));
          if (favPool.length) chosen = pickForSlot(favPool, context);
        }
        chosen = chosen || pickForSlot(pool, context);
      }
      if (!chosen) continue;
      meals.push(mealFromRecipe(chosen, slot.label));
    }
    days.push({ day: DAY_NAMES[d], date: date.toISOString().slice(0, 10), meals });
  }

  const plan = {
    id: crypto.randomUUID(),
    userId,
    title: `Week of ${weekStart.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}`,
    weekStart: weekStart.toISOString().slice(0, 10),
    createdAt: new Date().toISOString(),
    source,
    targets,
    days,
  };
  plan.summary = summarizePlan(plan);
  return plan;
}

export function summarizePlan(plan) {
  const meals = plan.days.flatMap((d) => d.meals);
  const weeklyCost = roundMoney(meals.reduce((sum, m) => sum + (m.costPerServing || 0), 0));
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
  const slot = slotsForMealsPerDay(profile.mealsPerDay).find((s) => s.mealType === meal.mealType) || { label: meal.slot, mealType: meal.mealType };
  const pool = eligibleRecipes(profile).filter((r) => r.mealType === meal.mealType);
  const fallbackPool = eligibleRecipes(profile, { ignoreDislikes: true }).filter((r) => r.mealType === meal.mealType);
  const candidates = (pool.length ? pool : fallbackPool).filter((r) => r.id !== meal.recipeId);
  const slotCalories = meal.nutrition.calories;
  const used = plan.days.flatMap((d) => d.meals.map((m) => m.recipeId));
  const ranked = candidates
    .filter((r) => !excludeRecipeIds.includes(r.id))
    .map((recipe) => ({ recipe, score: scoreRecipe(recipe, { profile, targets, slotCalories, usedIds: [...used, ...excludeRecipeIds], favorites: profile.favorites, mode }) }))
    .sort((a, b) => b.score - a.score);
  const next = ranked[0]?.recipe || candidates[0];
  if (!next) return { error: 'No alternative meals available for your dietary profile' };
  const replacement = mealFromRecipe(next, slot.label);
  return { meal: replacement, recipe: next };
}

export function buildGroceryList(plan, checks = {}) {
  const map = new Map();
  for (const day of plan.days) {
    for (const meal of day.meals) {
      for (const ing of meal.ingredients) {
        const key = `${ing.name.toLowerCase()}|${ing.unit}`;
        const qtyPerServing = ing.qty;
        if (!map.has(key)) {
          map.set(key, {
            key: slug(key), name: ing.name, unit: ing.unit, qty: 0, cost: 0,
            category: GROCERY_CATEGORIES.includes(ing.category) ? ing.category : 'Other', occurrences: 0,
          });
        }
        const item = map.get(key);
        item.qty = roundQty(item.qty + qtyPerServing);
        item.cost = roundMoney(item.cost + (ing.cost || 0));
        item.occurrences += 1;
      }
    }
  }
  const items = [...map.values()].map((item) => ({ ...item, checked: Boolean(checks[item.key]) }));
  const grouped = GROCERY_CATEGORIES
    .map((category) => ({ category, items: items.filter((i) => i.category === category).sort((a, b) => a.name.localeCompare(b.name)) }))
    .filter((g) => g.items.length);
  const totalCost = roundMoney(items.reduce((sum, i) => sum + i.cost, 0));
  return {
    planId: plan.id,
    categories: grouped,
    itemCount: items.length,
    checkedCount: items.filter((i) => i.checked).length,
    totalCost,
    budget: null,
  };
}

export function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
