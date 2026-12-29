import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, money } from '../api.js';
import { useApp } from '../state/AppContext.jsx';
import { EstimateNote, Icon, PageTitle, Spinner } from '../components/ui.jsx';

const CATEGORY_ICONS = {
  'Produce': 'leaf', 'Meat & Seafood': 'flame', 'Dairy & Eggs': 'heart', 'Bakery': 'book',
  'Pantry': 'list', 'Frozen': 'clock', 'Other': 'cart',
};

export default function Grocery() {
  const { pushToast } = useApp();
  const [plan, setPlan] = useState(null);
  const [grocery, setGrocery] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await api('/plans/current');
      setPlan(data.plan);
      setGrocery(data.plan?.grocery || null);
    } catch (err) {
      pushToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);
  useEffect(() => { load(); }, [load]);

  const setItemChecked = (state, key, checked) => {
    if (!state) return state;
    let checkedCount = 0;
    const categories = state.categories.map((c) => ({
      ...c,
      items: c.items.map((i) => {
        const next = i.key === key ? { ...i, checked } : i;
        if (next.checked) checkedCount += 1;
        return next;
      }),
    }));
    return { ...state, categories, checkedCount };
  };

  const toggleItem = async (item) => {
    if (!plan) return;
    const nextChecked = !item.checked;
    setBusyKey(item.key);
    setGrocery((current) => setItemChecked(current, item.key, nextChecked));
    try {
      const res = await api(`/plans/${plan.id}/grocery/${encodeURIComponent(item.key)}`, { method: 'PATCH', body: { checked: nextChecked } });
      setGrocery(res.grocery);
    } catch (err) {
      setGrocery((current) => setItemChecked(current, item.key, item.checked));
      pushToast(err.message, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const copyList = async () => {
    if (!grocery) return;
    const text = grocery.categories.map((c) => `${c.category.toUpperCase()}\n${c.items.map((i) => `- ${i.name} — ${i.qty} ${i.unit}${i.checked ? ' (bought)' : ''}`).join('\n')}`).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      pushToast('Grocery list copied to clipboard', 'success');
    } catch {
      pushToast('Copy is not available in this browser', 'error');
    }
  };

  if (loading) return <div className="page-loader"><Spinner /></div>;
  if (!plan || !grocery) {
    return (
      <div className="page fade-up">
        <PageTitle eyebrow="Grocery list" title="Your shopping list" text="Your grocery list is built automatically from your weekly meal plan." />
        <div className="card empty-card">
          <div className="empty-art"><img src="/images/wrap.jpg" alt="Fresh groceries wrap" /></div>
          <div>
            <h2>No meal plan yet</h2>
            <p className="muted">Generate a weekly plan first and we’ll combine every ingredient into one organised, checkable shopping list with estimated costs.</p>
            <Link to="/app/planner" className="btn btn-primary btn-lg"><Icon name="sparkle" size={17} /> Go to the meal planner</Link>
          </div>
        </div>
      </div>
    );
  }

  const done = grocery.checkedCount;
  const total = grocery.itemCount;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const over = grocery.budget ? grocery.totalCost - grocery.budget : 0;

  return (
    <div className="page fade-up">
      <PageTitle
        eyebrow="Grocery list"
        title="Your week, one shop"
        text={`Ingredients combined across all ${plan.days.reduce((s, d) => s + d.meals.length, 0)} meals — grouped by aisle, ticked off as you shop.`}
        actions={
          <div className="row gap-10 wrap">
            <button type="button" className="btn btn-outline" onClick={copyList}><Icon name="list" size={16} /> Copy list</button>
            <button type="button" className="btn btn-ghost" onClick={() => window.print()}><Icon name="cart" size={16} /> Print</button>
          </div>
        }
      />

      <section className="grocery-summary card">
        <div className="grocery-summary-top">
          <div>
            <p className="eyebrow">Progress</p>
            <h2>{done} of {total} items bought</h2>
          </div>
          <div className="grocery-cost">
            <p className="eyebrow">Estimated total</p>
            <strong>{money(grocery.totalCost)}</strong>
            <small>{grocery.budget ? `Budget ${money(grocery.budget)} · ${over > 0 ? `${money(over)} over` : `${money(Math.max(0, -over))} left`}` : 'No budget set'}</small>
          </div>
        </div>
        <div className="progress-track"><span style={{ width: `${pct}%` }} /></div>
      </section>

      <div className="grocery-grid">
        {grocery.categories.map((cat) => {
          const catDone = cat.items.filter((i) => i.checked).length;
          return (
            <section className="card grocery-cat" key={cat.category}>
              <div className="card-head">
                <h3><span className="cat-ic"><Icon name={CATEGORY_ICONS[cat.category] || 'cart'} size={17} /></span> {cat.category}</h3>
                <span className="chip subtle">{catDone}/{cat.items.length}</span>
              </div>
              <ul className="grocery-items">
                {cat.items.map((item) => (
                  <li key={item.key} className={item.checked ? 'checked' : ''}>
                    <label>
                      <input type="checkbox" checked={Boolean(item.checked)} disabled={busyKey === item.key} onChange={() => toggleItem(item)} />
                      <span className="tick" aria-hidden="true"><Icon name="check" size={13} /></span>
                      <span className="item-name">{item.name}</span>
                      <span className="item-qty">{item.qty} {item.unit}</span>
                      <span className="item-cost">{money(item.cost)}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <p className="cat-total">Est. {money(cat.items.reduce((s, i) => s + i.cost, 0))}</p>
            </section>
          );
        })}
      </div>

      <EstimateNote>Shopping costs are estimates based on average Australian supermarket prices and will vary by store and season.</EstimateNote>
    </div>
  );
}
