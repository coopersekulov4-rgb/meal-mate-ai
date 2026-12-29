import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, money } from '../api.js';
import { useApp } from '../state/AppContext.jsx';
import { EmptyState, EstimateNote, Icon, NutritionFacts, PageTitle, PaywallModal, RecipeModal, Spinner } from '../components/ui.jsx';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dateFor = (iso, offset) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export default function Planner() {
  const { pushToast } = useApp();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [swapping, setSwapping] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [paywall, setPaywall] = useState(null);
  const [dayIndex, setDayIndex] = useState(() => {
    const d = Number(params.get('day'));
    return params.get('day') !== null && Number.isInteger(d) && d >= 0 && d <= 6 ? d : 0;
  });

  const load = useCallback(async () => {
    try { const data = await api('/plans/current'); setPlan(data.plan); } catch (err) { setError(err.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  // Keep the selected day in sync with the URL (deep links from the dashboard) and,
  // on first load, jump to today's date inside the current plan.
  useEffect(() => {
    const raw = params.get('day');
    const d = Number(raw);
    if (raw !== null && Number.isInteger(d) && d >= 0 && d <= 6 && d !== dayIndex) setDayIndex(d);
  }, [params, dayIndex]);
  useEffect(() => {
    if (!plan || params.get('day') !== null) return;
    const idx = plan.days.findIndex((d) => d.date === todayISO());
    if (idx >= 0 && idx !== dayIndex) setDayIndex(idx);
  }, [plan, dayIndex, params]);

  const generate = async () => {
    setGenerating(true); setError('');
    try {
      const data = await api('/plans/generate', { method: 'POST', body: {} });
      setPlan(data.plan);
      const todayIdx = data.plan.days.findIndex((d) => d.date === todayISO());
      const nextDay = todayIdx >= 0 ? todayIdx : 0;
      setDayIndex(nextDay);
      setParams({ day: nextDay }, { replace: true });
      pushToast(data.plan.source === 'ai' ? 'New AI-generated week ready.' : 'New week ready.', 'success');
    } catch (err) {
      if (err.code === 'paywall') setPaywall('generate'); else setError(err.message);
    } finally { setGenerating(false); }
  };

  const regenerateMeal = async (di, mi) => {
    const key = `${di}-${mi}`;
    setSwapping(key);
    try {
      const data = await api('/plans/regenerate-meal', { method: 'POST', body: { planId: plan.id, dayIndex: di, mealIndex: mi } });
      setPlan(data.plan);
      pushToast(`Swapped in ${data.meal?.title || 'a new meal'}`, 'success');
    } catch (err) {
      if (err.code === 'paywall') setPaywall('swap'); else pushToast(err.message, 'error');
    } finally { setSwapping(null); }
  };

  const day = plan?.days?.[dayIndex];
  const dayTotals = useMemo(() => {
    if (!day) return { calories: 0, protein: 0, carbs: 0, fat: 0 };
    return day.meals.reduce((a, m) => ({ calories: a.calories + m.nutrition.calories, protein: a.protein + m.nutrition.protein, carbs: a.carbs + m.nutrition.carbs, fat: a.fat + m.nutrition.fat }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
  }, [day]);

  if (loading) return <div className="page-loader"><Spinner /></div>;

  return (
    <div className="page fade-up">
      <PageTitle
        eyebrow="AI meal planner"
        title="Your 7-day meal plan"
        subtitle={plan ? `${plan.title} - every meal is checked against your allergies, diet and budget.` : 'Generate a personalised plan with recipes, macros and a ready-made grocery list.'}
        actions={<button type="button" className="btn btn-primary btn-lg" onClick={generate} disabled={generating || !plan}>{generating ? <><Spinner small /> Generating…</> : <><Icon name="sparkle" size={18} /> Generate new plan</>}</button>}
      />
      {error ? <div className="form-error" role="alert"><Icon name="info" size={16} /> {error}</div> : null}

      {!plan ? (
        <div className="card empty-card">
          <EmptyState icon="calendar" title="No meal plan yet" text="Generate your first 7-day plan — it takes a few seconds and everything is tailored to your preferences." />
          <button type="button" className="btn btn-primary btn-lg" onClick={generate} disabled={generating}>{generating ? <><Spinner small /> Building your week…</> : <><Icon name="sparkle" size={18} /> Generate my 7-day plan</>}</button>
        </div>
      ) : (
        <>
          <div className="planner-meta">
            <span className="chip"><Icon name={plan.source === 'ai' ? 'sparkle' : 'leaf'} size={13} /> {plan.source === 'ai' ? 'Generated with AI' : 'Built-in planner'}</span>
            <span className="chip subtle">est. {money(plan.summary.weeklyCost)} ingredients</span>
            <span className="chip subtle">avg ~{plan.summary.avgCalories} cal · {plan.summary.avgProtein}g protein</span>
            {plan.rationale ? <p className="planner-rationale">{plan.rationale}</p> : null}
          </div>

          <div className="day-tabs" role="tablist" aria-label="Choose a day">
            {plan.days.map((d, i) => (
              <button type="button" role="tab" aria-selected={i === dayIndex} key={d.date} className={`day-tab ${i === dayIndex ? 'active' : ''} ${d.date === todayISO() ? 'today' : ''}`} onClick={() => { setDayIndex(i); setParams({ day: i }, { replace: true }); }}>
                <strong>{d.day.slice(0, 3)}</strong>
                <small>{new Date(`${d.date}T12:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}</small>
              </button>
            ))}
          </div>

          <div className="planner-grid">
            <div className="meal-plan-list">
              {day.meals.map((meal, mi) => (
                <article className="plan-meal card" key={meal.id}>
                  <div className="plan-meal-photo" onClick={() => setViewing(meal)} role="button" tabIndex={0} aria-label={`View recipe for ${meal.title}`} onKeyDown={(e) => e.key === 'Enter' && setViewing(meal)}>
                    <img src={meal.image} alt={meal.title} loading="lazy" />
                    <span className="slot-chip">{meal.slot}</span>
                  </div>
                  <div className="plan-meal-body">
                    <h3>{meal.title}</h3>
                    <p className="muted small">{meal.description}</p>
                    <div className="macro-row">
                      <span><strong>{meal.nutrition.calories}</strong> cal</span>
                      <span><strong>{meal.nutrition.protein}g</strong> protein</span>
                      <span><strong>{meal.nutrition.carbs}g</strong> carbs</span>
                      <span><strong>{meal.nutrition.fat}g</strong> fat</span>
                      <span className="muted">est.</span>
                    </div>
                    <div className="meal-detail-row">
                      <span><Icon name="clock" size={15} /> {meal.prepTime + meal.cookTime} min</span>
                      <span><Icon name="cart" size={15} /> ~{money(meal.costPerServing)}/serve</span>
                      <span><Icon name="list" size={15} /> {meal.ingredients.length} ingredients</span>
                    </div>
                    <div className="plan-meal-actions">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setViewing(meal)}>View recipe</button>
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => regenerateMeal(dayIndex, mi)} disabled={swapping === `${dayIndex}-${mi}`}>
                        {swapping === `${dayIndex}-${mi}` ? <><Spinner small /> Swapping…</> : <><Icon name="refresh" size={15} /> Replace meal</>}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
              <div className="planner-day-links">
                <button type="button" className="btn btn-ghost" disabled={dayIndex === 0} onClick={() => { setDayIndex(dayIndex - 1); setParams({ day: dayIndex - 1 }, { replace: true }); }}><Icon name="chevronLeft" size={16} /> {dayIndex > 0 ? plan.days[dayIndex - 1].day : ''}</button>
                <button type="button" className="btn btn-ghost" disabled={dayIndex === 6} onClick={() => { setDayIndex(dayIndex + 1); setParams({ day: dayIndex + 1 }, { replace: true }); }}>{dayIndex < 6 ? plan.days[dayIndex + 1].day : ''} <Icon name="chevronRight" size={16} /></button>
              </div>
            </div>

            <aside className="planner-side">
              <div className="card sticky">
                <div className="card-head"><h2>{day.day} overview</h2><span className="chip subtle">Estimates</span></div>
                <NutritionFacts totals={dayTotals} targets={plan.targets} />
                <hr className="divider" />
                <Link to="/app/grocery" className="btn btn-outline btn-block"><Icon name="cart" size={16} /> Shopping list for this week</Link>
                <Link to="/app/assistant" className="btn btn-ghost btn-block"><Icon name="chat" size={16} /> Ask for changes</Link>
                <p className="fine-print">Anything you don’t like? Replace a single meal, tweak your preferences in Settings, or ask the assistant to rebuild part of the week.</p>
              </div>
            </aside>
          </div>
        </>
      )}

      <EstimateNote />
      {paywall ? <PaywallModal reason={paywall} onClose={() => setPaywall(null)} /> : null}
      {viewing ? <RecipeModal meal={viewing} onClose={() => setViewing(null)} /> : null}
    </div>
  );
}
