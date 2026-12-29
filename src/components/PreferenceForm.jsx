import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../state/AppContext.jsx';
import { Icon, Logo } from '../components/ui.jsx';

const DEFAULT_FORM = {
  goal: 'eat-healthier', activity: 'moderate', diet: 'omnivore', age: 30, mealsPerDay: 3,
  weeklyBudget: 120, allergies: [], intolerances: [], favorites: [], dislikes: '',
  sexNote: '',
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
  { v: 2, l: '2', d: 'Brunch & dinner' }, { v: 3, l: '3', d: 'B, L & D' }, { v: 4, l: '4', d: '+ 1 snack' }, { v: 5, l: '5', d: '+ 2 snacks' },
];

function toggle(list, value) {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

/** Shared preference form used by onboarding (multi-step) and settings (single page). */
export function PreferenceForm({ profile, onSubmit, submitLabel = 'Save preferences' }) {
  const [form, setForm] = useState(() => ({ ...DEFAULT_FORM, ...(profile || {}), dislikes: (profile?.dislikes || []).join(', '), sexNote: undefined }));
  const meta = useMemo(() => ({}), []);
  const { meta: appMeta } = useApp();
  const goals = appMeta?.goals || [];
  const activityLevels = appMeta?.activityLevels || [];
  const diets = appMeta?.diets || Object.keys(DIET_BLURBS).map((id) => ({ id, label: id }));

  const submit = async (e) => {
    e.preventDefault();
    await onSubmit({
      goal: form.goal, activity: form.activity, diet: form.diet, age: Number(form.age),
      mealsPerDay: Number(form.mealsPerDay), weeklyBudget: Number(form.weeklyBudget),
      allergies: form.allergies, intolerances: form.intolerances, favorites: form.favorites,
      dislikes: String(form.dislikes || '').split(',').map((s) => s.trim()).filter(Boolean),
    });
  };

  return (
    <form id="prefs-form" className="pref-form" onSubmit={submit}>
      <fieldset className="pref-group">
        <legend>Dietary preference</legend>
        <div className="chip-grid">
          {diets.map((d) => {
            const id = d.id || d;
            const label = d.label || d.id || d;
            return (
              <button type="button" key={id} className={`choice-chip ${form.diet === id ? 'active' : ''}`} onClick={() => setForm({ ...form, diet: id })}>
                <strong>{label}</strong><small>{DIET_BLURBS[id] || ''}</small>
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
              <button type="button" key={a} className={`pill-chip ${form.allergies.includes(a) ? 'active' : ''}`} onClick={() => setForm({ ...form, allergies: toggle(form.allergies, a) })}>
                {form.allergies.includes(a) && <Icon name="check" size={13} />} {a}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset className="pref-group">
          <legend>Intolerances</legend>
          <div className="chip-row">
            {INTOLERANCE_OPTIONS.map((a) => (
              <button type="button" key={a} className={`pill-chip ${form.intolerances.includes(a) ? 'active' : ''}`} onClick={() => setForm({ ...form, intolerances: toggle(form.intolerances, a) })}>
                {form.intolerances.includes(a) && <Icon name="check" size={13} />} {a}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      <fieldset className="pref-group">
        <legend>Foods you love <small>tap to add or type your own</small></legend>
        <div className="chip-row">
          {FAVOURITE_SUGGESTIONS.map((f) => (
            <button type="button" key={f} className={`pill-chip ${form.favorites.includes(f) ? 'active' : ''}`} onClick={() => setForm({ ...form, favorites: toggle(form.favorites, f) })}>
              {form.favorites.includes(f) && <Icon name="check" size={13} />} {f}
            </button>
          ))}
        </div>
        <input type="text" className="plain-input" placeholder="e.g. tofu, blueberries (comma separated)"
          value={(form.favorites || []).filter((f) => !FAVOURITE_SUGGESTIONS.includes(f)).join(', ')}
          onChange={(e) => {
            const typed = e.target.value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
            setForm({ ...form, favorites: [...new Set([...form.favorites.filter((f) => FAVOURITE_SUGGESTIONS.includes(f)), ...typed])] });
          }} />
      </fieldset>

      <fieldset className="pref-group">
        <legend>Foods to avoid <small>we keep these out of your plans</small></legend>
        <input type="text" className="plain-input" placeholder="e.g. mushrooms, coriander, blue cheese"
          value={form.dislikes} onChange={(e) => setForm({ ...form, dislikes: e.target.value })} />
      </fieldset>

      <div className="pref-two">
        <label className="field">
          <span>Weekly grocery budget (AUD)</span>
          <input type="number" min="20" max="1000" step="5" value={form.weeklyBudget}
            onChange={(e) => setForm({ ...form, weeklyBudget: e.target.value })} />
          <small>Used to estimate the cost of your week and rank budget-friendly meals.</small>
        </label>
        <div className="field">
          <span>Meals per day</span>
          <div className="segmented">
            {MEALS_PER_DAY_OPTIONS.map((o) => (
              <button type="button" key={o.v} title={o.d} className={Number(form.mealsPerDay) === o.v ? 'active' : ''}
                onClick={() => setForm({ ...form, mealsPerDay: o.v })}>{o.l}</button>
            ))}
          </div>
          <small>{MEALS_PER_DAY_OPTIONS.find((o) => o.v === Number(form.mealsPerDay))?.d}</small>
        </div>
      </div>

      <button type="submit" className="btn btn-primary btn-lg btn-block">{submitLabel}</button>
      {!meta && null}
    </form>
  );
}

export default function Onboarding() {
  const { user, profile, meta, saveProfile, pushToast } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const initialStep = params.has('step') ? Math.min(2, Math.max(0, Number(params.get('step')))) : null;
  const [step, setStep] = useState(() => (profile ? 2 : initialStep ?? 0));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const GOAL_ICONS = { 'lose-weight': 'flame', 'build-muscle': 'sparkle', maintain: 'leaf', 'eat-healthier': 'heart', 'more-energy': 'sparkle' };
  const GOAL_DESC = {
    'lose-weight': 'Slight calorie deficit, higher protein, filling meals.',
    'build-muscle': 'Higher protein and calories to support training.',
    maintain: 'Balanced targets for steady weight and energy.',
    'eat-healthier': 'More vegetables, whole grains and variety.',
    'more-energy': 'Steady carbs, lighter meals and hydrated snacks.',
  };

  if (!user) return null;
  if (profile && params.has('edit') === false && initialStep === null && step !== 2) {
    // existing profiles editing preferences from onboarding link can still proceed
  }

  const submitDraft = async () => {
    const raw = new FormData(document.getElementById('prefs-form') || new FormData());
    return raw;
  };

  return (
    <div className="onboarding">
      <header className="onboarding-header">
        <Logo small />
        <span className="onboarding-step">Step {Math.min(step + 1, 3)} of 3</span>
      </header>
      <div className="onboarding-progress" aria-hidden="true">
        <span style={{ width: `${((step + 1) / 3) * 100}%` }} />
      </div>
      <main className="onboarding-main">
      {step === 0 ? (
        <section className="onboarding-card fade-up" key="s0">
          <p className="eyebrow">Let’s get personal</p>
          <h1>What are you here to achieve?</h1>
          <p className="muted">Your goal shapes the calories and protein we aim for across your week. You can change this later.</p>
          <div className="goal-grid">
            {(meta?.goals || []).map((g) => (
              <label key={g.id} className={`goal-card ${onboardingDraft.goal === g.id ? 'active' : ''}`}>
                <input type="radio" name="goal" value={g.id} checked={onboardingDraft.goal === g.id}
                  onChange={() => setDraft({ ...onboardingDraft, goal: g.id })} />
                <span className="goal-icon"><Icon name={GOAL_ICONS[g.id] || 'sparkle'} size={20} /></span>
                <strong>{g.label}</strong>
                <small>{GOAL_DESC[g.id] || ''}</small>
              </label>
            ))}
          </div>
          <div className="onboarding-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => setStep(1)}>
              Continue <Icon name="arrowRight" size={17} />
            </button>
          </div>
        </section>
      ) : null}
      {step === 1 ? (
        <section className="onboarding-card fade-up" key="s1">
          <p className="eyebrow">About your body & routine</p>
          <h1>Age and activity level</h1>
          <p className="muted">We use this to estimate daily energy needs. It is a general starting point, not medical advice.</p>
          <div className="pref-two">
            <label className="field">
              <span>Age</span>
              <input type="number" min="13" max="100" value={onboardingDraft.age}
                onChange={(e) => setDraft({ ...onboardingDraft, age: e.target.value })} />
            </label>
            <label className="field">
              <span>Meals per day</span>
              <div className="segmented">
                {MEALS_PER_DAY_OPTIONS.map((o) => (
                  <button type="button" key={o.v} className={Number(onboardingDraft.mealsPerDay) === o.v ? 'active' : ''}
                    onClick={() => setDraft({ ...onboardingDraft, mealsPerDay: o.v })}>{o.l}</button>
                ))}
              </div>
              <small>{MEALS_PER_DAY_OPTIONS.find((o) => o.v === Number(onboardingDraft.mealsPerDay))?.d}</small>
            </label>
          </div>
          <fieldset className="pref-group">
            <legend>Activity level</legend>
            <div className="activity-list">
              {(meta?.activityLevels || []).map((a) => (
                <label key={a.id} className={`activity-row ${onboardingDraft.activity === a.id ? 'active' : ''}`}>
                  <input type="radio" name="activity" checked={onboardingDraft.activity === a.id}
                    onChange={() => setDraft({ ...onboardingDraft, activity: a.id })} />
                  <span className="radio-dot" aria-hidden="true" />
                  {a.label}
                </label>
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
          <PreferenceForm
            profile={{ ...DEFAULT_FORM, ...onboardingDraft }}
            submitLabel={saving ? 'Saving your profile…' : 'Save & build my first week'}
            onSubmit={async (payload) => {
              setSaving(true);
              setError('');
              try {
                await saveProfile(payload);
                pushToast('Preferences saved — now generate your first week.', 'success');
                if (params.get('edit') === '1') navigate('/app/settings');
                else navigate('/app/dashboard?firstrun=1');
              } catch (err) {
                setError(err.message);
              } finally {
                setSaving(false);
              }
            }}
          />
        </section>
      ) : null}
      </main>
    </div>
  );

  function setDraft(d) { setOnboardingDraft({ ...d }); }
}
