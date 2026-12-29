import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../state/AppContext.jsx';
import { Icon, Logo } from '../components/ui.jsx';

const GOAL_ICONS = { 'lose-weight': 'flame', 'build-muscle': 'sparkle', maintain: 'leaf', 'eat-healthier': 'heart', 'more-energy': 'sparkle' };
const GOAL_DESC = {
  'lose-weight': 'Slight calorie deficit, higher protein, filling meals.',
  'build-muscle': 'Higher protein and calories to support training.',
  maintain: 'Balanced targets for steady weight and energy.',
  'eat-healthier': 'More vegetables, whole grains and variety.',
  'more-energy': 'Steady carbs, lighter meals and hydrated snacks.',
};
const DIET_BLURBS = {
  omnivore: 'Everything on the table',
  vegetarian: 'No meat or fish',
  vegan: 'Fully plant-based',
  pescatarian: 'Fish and seafood, no meat',
  'gluten-free': 'No gluten-containing grains',
  'dairy-free': 'No milk, yoghurt or cheese',
};
const ALLERGY_OPTIONS = ['gluten', 'dairy', 'egg', 'nuts', 'peanuts', 'soy', 'sesame', 'fish', 'shellfish'];
const INTOLERANCE_OPTIONS = ['gluten', 'dairy', 'egg', 'soy', 'nuts'];
const FAVOURITE_SUGGESTIONS = ['chicken', 'salmon', 'eggs', 'tofu', 'pasta', 'curry', 'salad', 'chickpeas', 'oats', 'prawns', 'beef', 'quinoa'];
const MEALS_PER_DAY_OPTIONS = [
  { v: 2, l: '2', d: 'Lunch & dinner' }, { v: 3, l: '3', d: 'Breakfast, lunch & dinner' },
  { v: 4, l: '4', d: 'Three meals + a snack' }, { v: 5, l: '5', d: 'Three meals + two snacks' },
];

const toggle = (list, value) => (list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);

export default function Onboarding() {
  const { user, profile, meta, saveProfile, pushToast } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editing = params.get('edit') === '1';
  const [step, setStep] = useState(editing ? 2 : 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState(() => ({
    goal: profile?.goal || 'eat-healthier',
    activity: profile?.activity || 'moderate',
    age: profile?.age || 30,
    mealsPerDay: profile?.mealsPerDay || 3,
    diet: profile?.diet || 'omnivore',
    weeklyBudget: profile?.weeklyBudget || 120,
    allergies: profile?.allergies || [],
    intolerances: profile?.intolerances || [],
    favorites: profile?.favorites || [],
    dislikesText: (profile?.dislikes || []).join(', '),
  }));
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  if (!user) return null;
  const diets = meta?.diets || Object.keys(DIET_BLURBS).map((id) => ({ id, label: id }));
  const goals = meta?.goals || Object.keys(GOAL_DESC).map((id) => ({ id, label: id.replace('-', ' ') }));
  const activityLevels = meta?.activityLevels || [{ id: 'sedentary', label: 'Sedentary' }, { id: 'moderate', label: 'Moderate' }];

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      await saveProfile({
        goal: form.goal, activity: form.activity, diet: form.diet, age: Number(form.age),
        mealsPerDay: Number(form.mealsPerDay), weeklyBudget: Number(form.weeklyBudget),
        allergies: form.allergies, intolerances: form.intolerances, favorites: form.favorites,
        dislikes: form.dislikesText.split(',').map((s) => s.trim()).filter(Boolean),
      });
      pushToast(editing ? 'Preferences updated' : 'Preferences saved — now generate your first week.', 'success');
      navigate(editing ? '/app/settings' : '/app/dashboard?firstrun=1');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="onboarding">
      <header className="onboarding-header">
        <Logo small />
        <span className="onboarding-step">Step {step + 1} of 3</span>
      </header>
      <div className="onboarding-progress" aria-hidden="true"><span style={{ width: `${((step + 1) / 3) * 100}%` }} /></div>
      <main className="onboarding-main">
        {step === 0 ? (
          <section className="onboarding-card fade-up" key="s0">
            <p className="eyebrow">Let’s get personal</p>
            <h1>What are you here to achieve?</h1>
            <p className="muted">Your goal shapes the calories and protein we aim for across your week. You can change this later.</p>
            <div className="goal-grid">
              {goals.map((g) => (
                <button type="button" key={g.id} className={`goal-card ${form.goal === g.id ? 'active' : ''}`} onClick={() => set({ goal: g.id })} aria-pressed={form.goal === g.id}>
                  <span className="goal-icon"><Icon name={GOAL_ICONS[g.id] || 'sparkle'} size={20} /></span>
                  <strong>{g.label}</strong>
                  <small>{GOAL_DESC[g.id] || ''}</small>
                </button>
              ))}
            </div>
            <div className="onboarding-actions">
              <span />
              <button type="button" className="btn btn-primary btn-lg" onClick={() => setStep(1)}>Continue <Icon name="arrowRight" size={17} /></button>
            </div>
          </section>
        ) : null}

        {step === 1 ? (
          <section className="onboarding-card fade-up" key="s1">
            <p className="eyebrow">About your body & routine</p>
            <h1>Age, activity and how often you eat</h1>
            <p className="muted">We use this to estimate daily energy needs. It is a general starting point, not medical advice.</p>
            <div className="pref-two">
              <label className="field">
                <span>Age</span>
                <input type="number" min="13" max="100" value={form.age} onChange={(e) => set({ age: e.target.value })} />
              </label>
              <div className="field">
                <span>Meals per day</span>
                <div className="segmented">
                  {MEALS_PER_DAY_OPTIONS.map((o) => (
                    <button type="button" key={o.v} className={Number(form.mealsPerDay) === o.v ? 'active' : ''} onClick={() => set({ mealsPerDay: o.v })}>{o.l}</button>
                  ))}
                </div>
                <small>{MEALS_PER_DAY_OPTIONS.find((o) => o.v === Number(form.mealsPerDay))?.d}</small>
              </div>
            </div>
            <fieldset className="pref-group">
              <legend>Activity level</legend>
              <div className="activity-list">
                {activityLevels.map((a) => (
                  <button type="button" key={a.id} className={`activity-row ${form.activity === a.id ? 'active' : ''}`} onClick={() => set({ activity: a.id })} aria-pressed={form.activity === a.id}>
                    <span className="radio-dot" aria-hidden="true" /> {a.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="onboarding-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setStep(0)}><Icon name="chevronLeft" size={16} /> Back</button>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => setStep(2)}>Continue <Icon name="arrowRight" size={17} /></button>
            </div>
          </section>
        ) : null}

        {step === 2 ? (
          <section className="onboarding-card fade-up" key="s2">
            <p className="eyebrow">Food rules & favourites</p>
            <h1>Diet, allergies, likes and budget</h1>
            <p className="muted">Every plan and swap is checked against this. Nothing here is shared with anyone.</p>
            {error ? <div className="form-error" role="alert"><Icon name="info" size={16} /> {error}</div> : null}

            <fieldset className="pref-group">
              <legend>Dietary preference</legend>
              <div className="chip-grid">
                {diets.map((d) => {
                  const id = d.id || d;
                  return (
                    <button type="button" key={id} className={`choice-chip ${form.diet === id ? 'active' : ''}`} onClick={() => set({ diet: id })} aria-pressed={form.diet === id}>
                      <strong>{d.label || id}</strong><small>{DIET_BLURBS[id] || ''}</small>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="pref-two">
              <fieldset className="pref-group">
                <legend>Food allergies <small>tap all that apply</small></legend>
                <div className="chip-row">
                  {ALLERGY_OPTIONS.map((a) => (
                    <button type="button" key={a} className={`pill-chip ${form.allergies.includes(a) ? 'active' : ''}`} onClick={() => set({ allergies: toggle(form.allergies, a) })} aria-pressed={form.allergies.includes(a)}>
                      {form.allergies.includes(a) && <Icon name="check" size={13} />} {a}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className="pref-group">
                <legend>Intolerances</legend>
                <div className="chip-row">
                  {INTOLERANCE_OPTIONS.map((a) => (
                    <button type="button" key={a} className={`pill-chip ${form.intolerances.includes(a) ? 'active' : ''}`} onClick={() => set({ intolerances: toggle(form.intolerances, a) })} aria-pressed={form.intolerances.includes(a)}>
                      {form.intolerances.includes(a) && <Icon name="check" size={13} />} {a}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>

            <fieldset className="pref-group">
              <legend>Foods you love <small>they show up early in your plan</small></legend>
              <div className="chip-row">
                {FAVOURITE_SUGGESTIONS.map((f) => (
                  <button type="button" key={f} className={`pill-chip ${form.favorites.includes(f) ? 'active' : ''}`} onClick={() => set({ favorites: toggle(form.favorites, f) })} aria-pressed={form.favorites.includes(f)}>
                    {form.favorites.includes(f) && <Icon name="check" size={13} />} {f}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="pref-group">
              <legend>Foods to avoid <small>comma separated, kept out of your plans</small></legend>
              <input type="text" className="plain-input" placeholder="e.g. mushrooms, coriander, blue cheese"
                value={form.dislikesText} onChange={(e) => set({ dislikesText: e.target.value })} />
            </fieldset>

            <div className="pref-two">
              <label className="field">
                <span>Weekly grocery budget (AUD)</span>
                <input type="number" min="20" max="1000" step="5" value={form.weeklyBudget} onChange={(e) => set({ weeklyBudget: e.target.value })} />
                <small>We estimate the cost of your week and rank budget-friendly meals.</small>
              </label>
            </div>

            <div className="onboarding-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setStep(1)}><Icon name="chevronLeft" size={16} /> Back</button>
              <button type="button" className="btn btn-primary btn-lg" onClick={submit} disabled={saving}>
                {saving ? 'Saving…' : editing ? 'Save preferences' : 'Save & build my first week'} {!saving && <Icon name="arrowRight" size={17} />}
              </button>
            </div>
            <p className="fine-print">Nutrition targets and grocery costs are estimates and not medical advice. Always check labels for allergens.</p>
          </section>
        ) : null}
      </main>
    </div>
  );
}
