import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, money } from '../api.js';
import { useApp } from '../state/AppContext.jsx';
import { EstimateNote, Icon, NutritionFacts, PaywallModal, RecipeModal, Spinner } from '../components/ui.jsx';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const isPremium = (subscription) => Boolean(subscription?.premium);

export default function Dashboard() {
  const { user, profile, subscription, pushToast } = useApp();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [paywall, setPaywall] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [swapping, setSwapping] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await api('/plans/current');
      setPlan(data.plan);
    } catch (err) { setError(err.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const generate = useCallback(async () => {
    if (generating) return;
    setGenerating(true);
    setError('');
    try {
      const data = await api('/plans/generate', { method: 'POST', body: {} });
      setPlan(data.plan);
      pushToast(data.plan.source === 'ai' ? 'Your new week is ready — generated with AI.' : 'Your new week is ready.', 'success');
    } catch (err) {
      if (err.code === 'paywall') { setPaywall('generate'); return; }
      setError(err.message);
    } finally { setGenerating(false); }
  }, [generating, pushToast]);

  const firstRun = params.get('firstrun') === '1';
  useEffect(() => {
    if (firstRun && !loading && !plan && !generating && isPremium(subscription)) {
      setParams({}, { replace: true });
      generate();
    }
  }, [firstRun, loading, plan, generating, subscription, generate, setParams]);

  const replaceMeal = async (dayIndex, mealIndex, meal) => {
    const key = `${dayIndex}-${mealIndex}`;
    setSwapping(key);
    try {
      const data = await api('/plans/regenerate-meal', { method: 'POST', body: { planId: plan.id, dayIndex, mealIndex } });
      setPlan(data.plan);
      pushToast(`Swapped in ${data.meal?.title || 'a new meal'}`, 'success');
    } catch (err) {
      if (err.code === 'paywall') { setPaywall('swap'); return; }
      pushToast(err.message, 'error');
    } finally { setSwapping(null); }
  };

  const today = todayISO();
  const todayDay = useMemo(() => {
    if (!plan) return null;
    return plan.days.find((d) => d.date === today) || plan.days[0];
  }, [plan, today]);

  const todayTotals = useMemo(() => {
    if (!todayDay) return { calories: 0, protein: 0, carbs: 0, fat: 0 };
    return todayDay.meals.reduce((acc, m) => ({
      calories: acc.calories + m.nutrition.calories, protein: acc.protein + m.nutrition.protein,
      carbs: acc.carbs + m.nutrition.carbs, fat: acc.fat + m.nutrition.fat,
    }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
  }, [todayDay]);

  if (loading) return <div className="page-loader"><Spinner /></div>;

  const firstName = (user?.name || 'there').split(' ')[0];
  const targets = plan?.targets || profile?.targets;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const nextMealSlot = todayDay?.meals?.[Math.min(todayDay.meals.length - 1, todayDay.meals.findIndex((m) => m.slot === 'dinner') >= 0 ? todayDay.meals.findIndex((m) => m.slot === 'dinner') : 0)];

  return (
    <div className="page dashboard fade-up">
      <div className="page-head">
        <div>
          <p className="eyebrow">{new Date().toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>{greeting}, {firstName} <span aria-hidden="true">🌿</span></h1>
          <p className="muted">Here’s your plan for the day — everything is checked against your preferences.</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn btn-primary btn-lg" onClick={generate} disabled={generating}>
            {generating ? <><Spinner small /> Generating…</> : <><Icon name="sparkle" size={18} /> Generate new meal plan</>}
          </button>
        </div>
      </div>

      {error ? <div className="form-error" role="alert"><Icon name="info" size={16} /> {error}</div> : null}

      {!plan ? (
        <section className="empty-card card">
          <div className="empty-art"><img src="/images/salad-bowl.jpg" alt="A colourful salad bowl" /></div>
          <div>
            <h2>Let’s build your first week</h2>
            <p className="muted">We’ll plan {profile?.mealsPerDay} meals a day, 7 days, shaped around your goal, allergies and {money(profile?.weeklyBudget || 0)} weekly budget.</p>
            <div className="row gap-12 wrap">
              <button type="button" className="btn btn-primary btn-lg" onClick={generate} disabled={generating}>
                {generating ? <><Spinner small /> Generating your week…</> : <><Icon name="sparkle" size={18} /> Generate my 7-day plan</>}
              </button>
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => navigate('/onboarding?edit=1')}>Adjust preferences</button>
            </div>
            {isPremium(subscription) ? null : <p className="fine-print">On the Free plan you get one new plan a week — generating again asks you to upgrade.</p>}
          </div>
        </section>
      ) : (
        <>
          <section className="dash-grid">
            <div className="card today-card">
              <div className="card-head">
                <div>
                  <h2><Icon name="flame" size={18} /> Today’s meals</h2>
                  <p className="muted small">{todayDay?.day} · {todayDay?.meals.length} meals planned</p>
                </div>
                <span className="chip"><Icon name={plan.source === 'ai' ? 'sparkle' : 'leaf'} size={13} /> {plan.source === 'ai' ? 'AI-generated' : 'Built-in planner'}</span>
              </div>
              <div className="meal-stack">
                {todayDay?.meals.map((meal, i) => (
                  <article className="meal-row" key={meal.id}>
                    <button type="button" className="meal-thumb" onClick={() => setViewing(meal)} aria-label={`View ${meal.title} recipe`}>
                      <img src={meal.image} alt={meal.title} loading="lazy" />
                    </button>
                    <div className="meal-row-body">
                      <span className="slot-tag">{meal.slot}</span>
                      <h3>{meal.title}</h3>
                      <p className="muted small">{meal.nutrition.calories} cal · {meal.nutrition.protein}g protein · {meal.prepTime + meal.cookTime} min · est.</p>
                    </div>
                    <div className="meal-row-actions">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setViewing(meal)}>Recipe</button>
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => replaceMeal(plan.days.indexOf(todayDay), i, meal)} disabled={swapping === `${plan.days.indexOf(todayDay)}-${i}`} title="Swap this meal for another">
                        {swapping === `${plan.days.indexOf(todayDay)}-${i}` ? <Spinner small /> : <Icon name="refresh" size={15} />}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>

            <div className="dash-side">
              <div className="card">
                <div className="card-head">
                  <h2>Daily overview</h2>
                  <span className="chip subtle">Estimates</span>
                </div>
                <NutritionFacts totals={todayTotals} targets={targets} />
              </div>
              <div className="card budget-card">
                <div className="card-head"><h2><Icon name="cart" size={18} /> Grocery list</h2></div>
                <p className="muted small">{plan.grocery.itemCount} items across {plan.grocery.categories.length} categories</p>
                <div className="budget-line">
                  <span>Estimated weekly shop</span>
                  <strong>{money(plan.grocery.totalCost)}</strong>
                </div>
                <p className="fine-print">Budget {money(plan.grocery.budget)} · {plan.grocery.totalCost <= plan.grocery.budget ? 'within budget' : `${money(plan.grocery.totalCost - plan.grocery.budget)} over`}</p>
                <Link to="/app/grocery" className="btn btn-outline btn-block">Open grocery list <Icon name="arrowRight" size={15} /></Link>
              </div>
            </div>
          </section>

          {nextMealSlot && plan.days.length ? (
            <section className="quick-strip">
              <Link to="/app/assistant" className="quick-card"><span className="quick-ic"><Icon name="chat" size={20} /></span><div><strong>Ask the food assistant</strong><small>“Make this week cheaper” · “Replace Friday dinner”</small></div><Icon name="chevronRight" size={16} /></Link>
              <Link to="/app/recipes" className="quick-card"><span className="quick-ic"><Icon name="book" size={20} /></span><div><strong>Browse recipes</strong><small>{plan.summary.uniqueRecipes} recipes in your plan</small></div><Icon name="chevronRight" size={16} /></Link>
            </section>
          ) : null}

          <section className="week-section">
            <div className="section-head">
              <div>
                <h2>Weekly meal plan</h2>
                <p className="muted small">{plan.title} · {plan.summary.mealCount} meals · est. {money(plan.summary.weeklyCost)} ingredients</p>
              </div>
              <Link to="/app/planner" className="btn btn-ghost btn-sm">Open full planner <Icon name="arrowRight" size={14} /></Link>
            </div>
            <div className="week-grid">
              {plan.days.map((d, di) => {
                const isToday = d.date === today;
                const dayCals = d.meals.reduce((s, m) => s + m.nutrition.calories, 0);
                return (
                  <Link to={`/app/planner?day=${di}`} key={d.date} className={`day-card ${isToday ? 'today' : ''}`}>
                    <div className="day-card-head"><strong>{d.day}</strong><small>{new Date(`${d.date}T12:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}</small></div>
                    <div className="day-photos">
                      {d.meals.slice(0, 3).map((m) => <img key={m.id} src={m.image} alt={m.title} loading="lazy" />)}
                    </div>
                    <div className="day-card-foot"><span>{d.meals.length} meals</span><span>~{dayCals} cal</span></div>
                    {isToday ? <span className="today-flag">Today</span> : null}
                  </Link>
                );
              })}
            </div>
          </section>
        </>
      )}

      <EstimateNote />
      {paywall ? <PaywallModal reason={paywall} onClose={() => setPaywall(null)} /> : null}
      {viewing ? <RecipeModal meal={viewing} onClose={() => setViewing(null)} /> : null}
    </div>
  );
}
