// AI layer: uses any OpenAI-compatible chat completions endpoint when configured.
// Without credentials the app falls back to the deterministic engine in planner.js.

export function aiConfig(env = process.env) {
  const apiKey = env.OPENAI_API_KEY || env.AI_API_KEY || '';
  if (!apiKey) return null;
  const baseUrl = (env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = env.AI_MODEL || 'gpt-4o-mini';
  return { apiKey, baseUrl, model };
}

export function isAiConfigured(env = process.env) {
  return Boolean(aiConfig(env));
}

export async function aiChat(messages, { json = true, temperature = 0.4, maxTokens = 1400, timeoutMs = 45000 } = {}, env = process.env) {
  const cfg = aiConfig(env);
  if (!cfg) return { ok: false, reason: 'not_configured' };
  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature,
        max_tokens: maxTokens,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.error(`[ai] provider returned ${res.status}: ${body.slice(0, 300)}`);
      return { ok: false, reason: `provider_status_${res.status}`, status: res.status };
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content || '';
    if (!json) return { ok: true, text, model: cfg.model };
    const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    try {
      return { ok: true, data: JSON.parse(cleaned), model: cfg.model };
    } catch {
      console.error('[ai] response was not valid JSON');
      return { ok: false, reason: 'invalid_json' };
    }
  } catch (err) {
    console.error('[ai] request failed:', err.message);
    return { ok: false, reason: err.name === 'TimeoutError' ? 'timeout' : 'network_error' };
  }
}

export function planGenerationMessages(profile, candidates, slots) {
  const catalogue = candidates.map((r) => ({
    id: r.id, title: r.title, mealType: r.mealType, calories: r.nutrition.calories,
    protein: r.nutrition.protein, tags: r.tags, costPerServing: Math.round(r.ingredients.reduce((s, i) => s + i.cost, 0) / r.servings * 100) / 100,
  }));
  const slotList = slots.map((s) => s.label).join(', ');
  return [
    {
      role: 'system',
      content: 'You are MealMate AI, a nutrition-savvy meal planning assistant. You must ONLY choose recipe ids from the provided catalogue. Never choose a recipe that conflicts with dietary preferences or contains an allergen the user must avoid. Respond with JSON only.',
    },
    {
      role: 'user',
      content: `Create a 7-day meal plan.
User profile: goal=${profile.goal}, age=${profile.age}, activity=${profile.activity}, diet=${profile.diet}, mealsPerDay=${profile.mealsPerDay}, weeklyBudgetAUD=${profile.weeklyBudget}, allergies=${profile.allergies.join('|') || 'none'}, intolerances=${profile.intolerances.join('|') || 'none'}, favourite foods=${profile.favorites.join('|') || 'none'}, disliked foods=${profile.dislikes.join('|') || 'none'}.
Daily slots on every day: ${slotList}. Snack slots each need one recipe id (return snacks as an array in order).
Aim for variety: avoid repeating the same recipe on consecutive days, keep weekly cost near the budget and favour recipes that support the goal.
Catalogue: ${JSON.stringify(catalogue)}
Return JSON exactly: {"picks":{"1":{"breakfast":"id","lunch":"id","dinner":"id","snack":["id"]},"2":{...} ... "7":{...}},"rationale":"one sentence"}`,
    },
  ];
}

export function assistantMessages({ profile, plan, catalogue, history, message, slots }) {
  const compactPlan = plan
    ? plan.days.map((d, di) => ({
        dayIndex: di, day: d.day,
        meals: d.meals.map((m, mi) => ({ mealIndex: mi, slot: m.slot, title: m.title, calories: m.nutrition.calories, protein: m.nutrition.protein, cost: m.costPerServing })),
      }))
    : [];
  const compactCatalogue = catalogue.map((r) => ({ id: r.id, title: r.title, mealType: r.mealType, calories: r.nutrition.calories, protein: r.nutrition.protein, cost: Math.round(r.ingredients.reduce((s, i) => s + i.cost, 0) / r.servings * 100) / 100, allergens: r.allergens, dietTags: r.dietTags }));
  return [
    {
      role: 'system',
      content: `You are MealMate AI, a friendly nutrition and meal-planning assistant. All nutrition numbers are estimates. Respect the user's diet and allergies strictly.
You can change the user's plan by returning an action. Allowed actions:
{"type":"replace","dayIndex":<0-6>,"mealIndex":<index in that day>,"recipeId":"<id from catalogue, optional>"}
{"type":"regenerate_slot","mealType":"breakfast|lunch|dinner|snack","mode":"cheaper|high-protein|balanced","recipeId":"<optional id>"}
{"type":"none"}
Return JSON only: {"reply":"<short, warm, useful answer>","action":{...}}`,
    },
    {
      role: 'user',
      content: `User profile: ${JSON.stringify(profile)}
Targets: ${JSON.stringify(plan?.targets || {})} (estimates)
Current plan (dayIndex/mealIndex): ${JSON.stringify(compactPlan)}
Catalogue: ${JSON.stringify(compactCatalogue)}
Slots per day: ${slots.map((s) => s.label).join(', ')}`,
    },
    ...history.slice(-6).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
    { role: 'user', content: message },
  ];
}
