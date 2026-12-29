import { useCallback, useEffect, useRef, useState } from 'react';
import { api, money } from '../api.js';
import { useApp } from '../state/AppContext.jsx';
import { EmptyState, EstimateNote, Icon, PageTitle, PaywallModal, RecipeModal, Spinner } from '../components/ui.jsx';

const MEAL_TYPES = [
  { v: '', l: 'All meals' }, { v: 'breakfast', l: 'Breakfast' }, { v: 'lunch', l: 'Lunch' },
  { v: 'dinner', l: 'Dinner' }, { v: 'snack', l: 'Snacks' },
];

export default function Recipes() {
  const { meta, pushToast, subscription } = useApp();
  const [recipes, setRecipes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [diet, setDiet] = useState('');
  const [mealType, setMealType] = useState('');
  const [maxCost, setMaxCost] = useState('');
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [paywallMessage, setPaywallMessage] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const rid = ++requestId.current;
    const qs = new URLSearchParams();
    if (q.trim()) qs.set('q', q.trim());
    if (diet) qs.set('diet', diet);
    if (mealType) qs.set('mealType', mealType);
    if (maxCost) qs.set('maxCost', maxCost);
    if (favouritesOnly) qs.set('favourites', '1');
    try {
      const data = await api(`/recipes${qs.toString() ? `?${qs}` : ''}`);
      // Ignore stale responses when filters changed while a request was in flight.
      if (rid === requestId.current) setRecipes(data.recipes);
    } catch (err) {
      if (rid === requestId.current) pushToast(err.message, 'error');
    } finally {
      if (rid === requestId.current) setLoading(false);
    }
  }, [q, diet, mealType, maxCost, favouritesOnly, pushToast]);

  // Single debounced loader: typing waits 250ms, filter changes run immediately.
  useEffect(() => {
    const timer = setTimeout(load, q.trim() ? 250 : 0);
    return () => clearTimeout(timer);
  }, [load, q]);

  const toggleFavourite = async (recipe) => {
    setBusyId(recipe.id);
    try {
      const res = await api(`/recipes/${recipe.id}/favorite`, { method: 'POST', body: {} });
      setRecipes((list) => list.map((r) => (r.id === recipe.id ? { ...r, saved: res.saved } : r)).filter((r) => !favouritesOnly || r.saved));
      pushToast(res.saved ? `Saved ${recipe.title} to favourites` : `Removed ${recipe.title} from favourites`, 'success');
    } catch (err) {
      if (err.status === 402) setPaywallMessage(err.message);
      else pushToast(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const savedCount = recipes.filter((r) => r.saved).length;
  const diets = meta?.diets || [];

  return (
    <div className="page fade-up">
      <PageTitle
        eyebrow="Recipe library"
        title="Recipes worth planning around"
        text="Search, filter and save recipes. Everything is labelled with estimated nutrition and cost per serve."
      />

      <div className="filters card">
        <div className="search-box">
          <Icon name="search" size={18} />
          <input type="search" placeholder="Search recipes, ingredients or tags…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search recipes" />
        </div>
        <div className="filter-row">
          <label className="filter">
            <span>Meal type</span>
            <select value={mealType} onChange={(e) => setMealType(e.target.value)}>
              {MEAL_TYPES.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}
            </select>
          </label>
          <label className="filter">
            <span>Dietary</span>
            <select value={diet} onChange={(e) => setDiet(e.target.value)}>
              <option value="">Any</option>
              {diets.map((d) => <option key={d.id} value={d.id}>{d.label || d.id}</option>)}
            </select>
          </label>
          <label className="filter">
            <span>Max cost / serve</span>
            <select value={maxCost} onChange={(e) => setMaxCost(e.target.value)}>
              <option value="">Any</option>
              <option value="3">Under $3</option>
              <option value="5">Under $5</option>
              <option value="8">Under $8</option>
            </select>
          </label>
          <button type="button" className={`toggle-chip ${favouritesOnly ? 'active' : ''}`} onClick={() => setFavouritesOnly((v) => !v)} aria-pressed={favouritesOnly}>
            <Icon name="heart" size={16} filled={favouritesOnly} /> Favourites only
          </button>
        </div>
      </div>

      <div className="result-line">
        <span className="muted small">{loading ? 'Loading recipes…' : `${recipes.length} recipe${recipes.length === 1 ? '' : 's'}`}{savedCount ? ` · ${savedCount} saved shown` : ''}</span>
        {!subscription?.premium ? <span className="chip subtle">Free: save up to {meta?.freeLimits?.favorites ?? 8} favourites</span> : null}
      </div>

      {loading ? (
        <div className="page-loader"><Spinner /></div>
      ) : recipes.length === 0 ? (
        <div className="card">
          <EmptyState icon="search" title="No recipes match those filters" text="Try a different search term or clear a filter.">
            <button type="button" className="btn btn-outline" onClick={() => { setQ(''); setDiet(''); setMealType(''); setMaxCost(''); setFavouritesOnly(false); }}>Clear filters</button>
          </EmptyState>
        </div>
      ) : (
        <div className="recipe-grid-cards">
          {recipes.map((r) => (
            <article className="recipe-card" key={r.id}>
              <button type="button" className="recipe-card-photo" onClick={() => setViewing(r.id)} aria-label={`View ${r.title}`}>
                <img src={r.image} alt={r.title} loading="lazy" />
                <span className="recipe-mealtype">{r.mealType}</span>
              </button>
              <button type="button" className={`fav-btn ${r.saved ? 'saved' : ''}`} onClick={() => toggleFavourite(r)} disabled={busyId === r.id}
                aria-label={r.saved ? `Remove ${r.title} from favourites` : `Save ${r.title} to favourites`} aria-pressed={r.saved}>
                {busyId === r.id ? <Spinner small /> : <Icon name="heart" size={18} filled={r.saved} />}
              </button>
              <div className="recipe-card-body">
                <h3>{r.title}</h3>
                <p className="muted small">{r.description}</p>
                <div className="macro-row">
                  <span><strong>{r.nutrition.calories}</strong> cal</span>
                  <span><strong>{r.nutrition.protein}g</strong> protein</span>
                  <span><strong>{r.prepTime + r.cookTime} min</strong></span>
                  <span className="muted">est.</span>
                </div>
                <div className="recipe-card-foot">
                  <span className="tag-row">{(r.dietTags || []).slice(0, 2).map((t) => <span className="tag" key={t}>{t}</span>)}</span>
                  <strong className="price">{money(r.costPerServing)}<small>/serve</small></strong>
                </div>
                {!r.fitsProfile ? <p className="warn-line"><Icon name="info" size={13} /> Contains something on your avoid list</p> : null}
                <button type="button" className="btn btn-outline btn-sm btn-block" onClick={() => setViewing(r.id)}>View recipe</button>
              </div>
            </article>
          ))}
        </div>
      )}

      <EstimateNote>Nutrition and cost per serve are estimates based on typical ingredients.</EstimateNote>
      {viewing ? <RecipeModal recipeId={viewing} onClose={() => { setViewing(null); load(); }} /> : null}
      {paywallMessage ? (
        <PaywallModal message={paywallMessage} onClose={() => setPaywallMessage(null)} />
      ) : null}
    </div>
  );
}
