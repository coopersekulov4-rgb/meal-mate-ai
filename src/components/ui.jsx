import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money } from '../api.js';
import { useApp } from '../state/AppContext.jsx';

const PATHS = {
  leaf: 'M11 20A7 7 0 0 1 4 13c0-5 4-9 16-10 0 12-5 15-9 17ZM4 20c3-6 7-9 12-11',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z',
  cart: 'M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h8.6a2 2 0 0 0 2-1.6L21 8H6M9 20h.01M18 20h.01',
  book: 'M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2V5ZM19 17H6a2 2 0 0 0-2 2M8 7h8M8 11h5',
  calendar: 'M4 6h16v14H4V6ZM4 10h16M8 3v4M16 3v4',
  home: 'M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6',
  chat: 'M4 5h16v11H9l-5 4V5ZM8 9h8M8 12.5h5',
  crown: 'M3 8l4 3 5-6 5 6 4-3-2 11H5L3 8ZM7 15h10',
  heart: 'M12 20s-7-4.4-7-9.5A4 4 0 0 1 12 8a4 4 0 0 1 7 2.5C19 15.6 12 20 12 20Z',
  check: 'M5 12.5l4.5 4.5L19 7',
  x: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l5 5',
  chevronRight: 'M9 5l7 7-7 7',
  chevronLeft: 'M15 5l-7 7 7 7',
  menu: 'M4 7h16M4 12h16M4 17h16',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2',
  flame: 'M12 21c4 0 6-2.7 6-6 0-4-4-5.5-4-9 0 0-3 2-3 5-1 0-2-1-2-1-1 1.6-3 2.8-3 5 0 3.3 2 6 6 6Z',
  coins: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v10M15 9.5c-.6-1-1.7-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.6 3 2 3 .9 3 2-1.3 2-3 2c-1.3 0-2.4-.5-3-1.5',
  lock: 'M6 11h12v9H6v-9ZM8 11V8a4 4 0 0 1 8 0v3',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 20c1.2-3.6 4.2-5 8-5s6.8 1.4 8 5',
  logout: 'M10 5H5v14h5M14 8l4 4-4 4M18 12H9',
  shield: 'M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6l7-3ZM9 12l2.2 2.2L15 10.5',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v6M12 7.5h.01',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10 11v6M14 11v6',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 13.5l1.6 1.2-1.6 2.8-1.9-.6a7 7 0 0 1-2 1.2l-.3 2h-3.2l-.3-2a7 7 0 0 1-2-1.2l-1.9.6-1.6-2.8 1.6-1.2a7 7 0 0 1 0-2.4L4.2 9.5l1.6-2.8 1.9.6a7 7 0 0 1 2-1.2l.3-2h3.2l.3 2a7 7 0 0 1 2 1.2l1.9-.6 1.6 2.8-1.6 1.2a7 7 0 0 1 0 2.4Z',
  send: 'M4 12l16-8-6 16-2.5-6.5L4 12Z',
  wallet: 'M4 7h15v12H5a1 1 0 0 1-1-1V7ZM4 7c0-1.7 1-3 3-3h10v3M16 13h2',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
};

export function Icon({ name, size = 20, className = '', filled = false }) {
  const d = PATHS[name] || PATHS.info;
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function Logo({ small = false }) {
  return (
    <Link to="/" className={`logo ${small ? 'logo-small' : ''}`} aria-label="MealMate AI home">
      <span className="logo-mark"><Icon name="leaf" size={small ? 16 : 19} /></span>
      <span className="logo-text">MealMate<span className="logo-ai"> AI</span></span>
    </Link>
  );
}

export function Spinner({ label = 'Loading' }) {
  return (
    <div className="spinner-wrap" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function FullLoader() {
  return (
    <div className="full-loader">
      <span className="spinner spinner-light" aria-hidden="true" />
      <p>Preparing your kitchen…</p>
    </div>
  );
}

export function Modal({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}
        onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function EstimateNote({ children }) {
  return (
    <p className="estimate-note">
      <Icon name="info" size={14} /> {children || 'Nutrition values and costs are estimates only, not medical advice.'}
    </p>
  );
}

export function NutritionFacts({ nutrition, targets, compact = false }) {
  const n = nutrition || {};
  const t = targets || {};
  const rows = [
    { key: 'calories', label: 'Calories', value: `${n.calories ?? 0}`, unit: 'kcal', target: t.calories, color: 'var(--forest-700)' },
    { key: 'protein', label: 'Protein', value: `${n.protein ?? 0}`, unit: 'g', target: t.protein, color: 'var(--leaf)' },
    { key: 'carbs', label: 'Carbs', value: `${n.carbs ?? 0}`, unit: 'g', target: t.carbs, color: 'var(--gold)' },
    { key: 'fat', label: 'Fat', value: `${n.fat ?? 0}`, unit: 'g', target: t.fat, color: 'var(--berry)' },
  ];
  return (
    <div className={`nutrition ${compact ? 'nutrition-compact' : ''}`}>
      {rows.map((r) => {
        const pct = r.target ? Math.min(100, Math.round((Number(r.value) / r.target) * 100)) : null;
        return (
          <div className="nut-row" key={r.key}>
            <div className="nut-label">
              <span>{r.label}</span>
              <strong>{r.value}<em>{r.unit}</em>{r.target ? <small> / {r.target}{r.unit}</small> : null}</strong>
            </div>
            <div className="nut-bar"><span style={{ width: `${pct ?? 40}%`, background: r.color }} /></div>
          </div>
        );
      })}
    </div>
  );
}

export function RecipeModal({ recipeId, meal, onClose }) {
  const [recipe, setRecipe] = useState(meal || null);
  const [loading, setLoading] = useState(!meal);
  const [saved, setSaved] = useState(Boolean(meal?.saved));
  const { pushToast, isPremium } = useApp();

  useEffect(() => {
    if (meal || !recipeId) return;
    let alive = true;
    setLoading(true);
    api(`/recipes/${recipeId}`)
      .then((d) => { if (alive) { setRecipe(d.recipe); setSaved(Boolean(d.recipe.saved)); } })
      .catch((e) => { if (alive) { pushToast(e.message, 'error'); onClose?.(); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [recipeId, meal, pushToast, onClose]);

  if (loading || !recipe) {
    return <Modal title="Recipe" onClose={onClose} wide><div className="modal-loading"><Spinner /></div></Modal>;
  }

  const toggleSave = async () => {
    if (!recipeId) return;
    try {
      const res = await api(`/recipes/${recipeId}/favorite`, { method: 'POST', body: {} });
      setSaved(res.saved);
      pushToast(res.saved ? 'Saved to your favourites' : 'Removed from favourites', 'success');
    } catch (e) {
      pushToast(e.message, 'error');
      if (e.status === 402) pushToast('Upgrade to Premium for unlimited favourites.', 'info');
    }
  };

  return (
    <Modal title={recipe.slot ? `${recipe.slot} · recipe` : 'Recipe'} onClose={onClose} wide>
      <div className="recipe-full">
        <div className="recipe-full-hero">
          <img src={recipe.image} alt={recipe.title} loading="lazy" />
        </div>
        <div className="recipe-full-head">
          <div>
            <h2>{recipe.title}</h2>
            <p className="muted">{recipe.description}</p>
            <div className="tag-row">
              {(recipe.dietTags || []).map((t) => <span className="tag" key={t}>{t}</span>)}
              {(recipe.tags || []).filter((t) => !['budget'].includes(t)).map((t) => <span className="tag tag-soft" key={t}>{t}</span>)}
            </div>
          </div>
          {recipeId ? (
            <button type="button" className={`save-btn ${saved ? 'saved' : ''}`} onClick={toggleSave} aria-pressed={saved}>
              <Icon name="heart" size={18} filled={saved} /> {saved ? 'Saved' : 'Save'}
            </button>
          ) : null}
        </div>
        <div className="recipe-meta-strip">
          <span><Icon name="clock" size={15} /> {recipe.prepTime} min prep</span>
          <span><Icon name="clock" size={15} /> {recipe.cookTime} min cook</span>
          <span><Icon name="flame" size={15} /> ~{recipe.nutrition?.calories ?? 0} kcal / serve</span>
          <span><Icon name="coins" size={15} /> ~{money(recipe.costPerServing)} / serve</span>
        </div>
        <div className="recipe-grid">
          <section>
            <h4>Ingredients <small>({recipe.ingredients?.length || 0})</small></h4>
            <ul className="ing-list">
              {(recipe.ingredients || []).map((i, idx) => (
                <li key={`${i.name}-${idx}`}>
                  <span>{i.name}</span>
                  <em>{i.qty} {i.unit}</em>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h4>Estimated nutrition per serve</h4>
            <NutritionFacts nutrition={recipe.nutrition} />
            <EstimateNote>Serving nutrition and cost are estimates.</EstimateNote>
            <h4>Method</h4>
            <ol className="step-list">
              {(recipe.steps || []).map((s, idx) => <li key={idx}>{s}</li>)}
            </ol>
          </section>
        </div>
      </div>
    </Modal>
  );
}

export function PaywallModal({ title = 'This is a Premium feature', message, onClose }) {
  const { meta } = useApp();
  return (
    <Modal title={title} onClose={onClose}>
      <div className="paywall">
        <span className="paywall-badge"><Icon name="crown" size={18} /></span>
        <p>{message || 'Upgrade to MealMate AI Premium for unlimited meal plans, advanced personalisation and unlimited AI assistance.'}</p>
        <div className="paywall-plans">
          <div className="paywall-plan"><strong>$9.99</strong><span>AUD / month</span></div>
          <div className="paywall-plan paywall-plan-best"><strong>$79.99</strong><span>AUD / year</span><em>Save 33%</em></div>
        </div>
        <Link to="/app/subscription" className="btn btn-primary btn-block" onClick={onClose}>
          See Premium <Icon name="arrowRight" size={16} />
        </Link>
        <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>Not now</button>
      </div>
    </Modal>
  );
}

export function EmptyState({ icon = 'leaf', title, text, children }) {
  return (
    <div className="empty fade-up">
      <span className="empty-icon"><Icon name={icon} size={26} /></span>
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </div>
  );
}

export function PageTitle({ eyebrow, title, text, actions }) {
  return (
    <div className="page-title fade-up">
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1>{title}</h1>
        {text ? <p className="muted">{text}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </div>
  );
}
