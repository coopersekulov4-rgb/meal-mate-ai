import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, money } from '../api.js';
import { useApp } from '../state/AppContext.jsx';
import { EstimateNote, Icon, PageTitle, Spinner } from '../components/ui.jsx';

const FREE_FEATURES = [
  'One new 7-day meal plan each week',
  'Full recipe library with search & filters',
  'Save up to 8 favourite recipes',
  'Grocery list with estimated costs',
  '5 assistant messages per day',
];
const PREMIUM_FEATURES = [
  'Unlimited 7-day meal plans, any time',
  'Unlimited individual meal swaps & regenerations',
  'Unlimited AI food assistant & plan edits',
  'Advanced personalisation by budget, protein & cost',
  'Unlimited saved favourite recipes',
];

export default function Subscription() {
  const { subscription, refresh, pushToast, meta } = useApp();
  const [params, setParams] = useSearchParams();
  const [prices, setPrices] = useState(null);
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);
  const [confirming, setConfirming] = useState(false);

  const loadPrices = useCallback(async () => {
    try {
      const data = await api('/subscription');
      setPrices(data.prices);
    } catch (err) { setMessage({ tone: 'error', text: err.message }); }
  }, []);
  useEffect(() => { loadPrices(); }, [loadPrices]);

  const sessionId = params.get('session_id');
  useEffect(() => {
    if (!sessionId) return;
    let alive = true;
    setConfirming(true);
    api(`/billing/confirm?session_id=${encodeURIComponent(sessionId)}`)
      .then(async () => { if (!alive) return; await refresh(); pushToast('Welcome to MealMate AI Premium!', 'success'); })
      .catch((err) => { if (alive) setMessage({ tone: err.status === 402 || err.status === 503 ? 'warn' : 'error', text: err.message }); })
      .finally(() => { if (alive) { setConfirming(false); setParams({}, { replace: true }); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  useEffect(() => {
    if (params.get('checkout') === 'cancelled') {
      setMessage({ tone: 'info', text: 'Checkout cancelled — you have not been charged.' });
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startCheckout = async (interval) => {
    setBusy(interval);
    setMessage(null);
    try {
      const data = await api('/billing/checkout', { method: 'POST', body: { interval } });
      if (data.url) window.location.href = data.url;
    } catch (err) {
      setMessage({ tone: err.status === 503 ? 'warn' : 'error', text: err.message });
    } finally { setBusy(null); }
  };

  const cancel = async () => {
    setBusy('cancel');
    setMessage(null);
    try {
      await api('/billing/cancel', { method: 'POST', body: {} });
      await refresh();
      pushToast('Subscription will end at the close of your billing period.', 'info');
    } catch (err) {
      setMessage({ tone: 'warn', text: err.message });
    } finally { setBusy(null); }
  };

  const premium = Boolean(subscription?.premium);
  const monthly = prices?.monthly || meta?.prices?.monthly || { amount: 999, currency: 'aud' };
  const annual = prices?.annual || meta?.prices?.annual || { amount: 7999, currency: 'aud' };
  const paymentsConfigured = Boolean(meta?.payments?.checkout);
  const fmt = (p) => money((p.amount ?? 0) / 100);

  return (
    <div className="page subscription-page fade-up">
      <PageTitle
        eyebrow="Subscription"
        title={premium ? 'You’re on Premium' : 'Fuel your week for less than a coffee a day'}
        text={premium ? 'Unlimited plans, unlimited swaps and unlimited AI assistance — thank you for supporting MealMate AI.' : 'Start free. Upgrade when you want unlimited meal plans, swaps and AI help. Cancel any time.'}
      />

      {confirming ? <div className="notice"><Spinner small /> Confirming your subscription…</div> : null}
      {message ? <div className={`notice ${message.tone === 'error' ? 'error' : ''}`} role="status"><Icon name="info" size={15} /> {message.text}</div> : null}

      <section className="plan-grid">
        <div className="plan-card card">
          <div className="plan-head">
            <p className="eyebrow">Free</p>
            <h2>Get started</h2>
            <div className="price-amount"><span>$0</span><em>AUD</em></div>
          </div>
          <ul className="plan-features">
            {FREE_FEATURES.map((f) => <li key={f}><Icon name="check" size={16} /> {f}</li>)}
          </ul>
          {!premium ? <span className="plan-current"><Icon name="check" size={15} /> Your current plan</span> : <span className="plan-muted">Included</span>}
        </div>

        <div className="plan-card card featured">
          <span className="plan-ribbon">Most popular</span>
          <div className="plan-head">
            <p className="eyebrow">Premium · monthly</p>
            <h2>Month by month</h2>
            <div className="price-amount"><span>{fmt(monthly)}</span><em>AUD / month</em></div>
          </div>
          <ul className="plan-features">
            {PREMIUM_FEATURES.map((f) => <li key={f}><Icon name="check" size={16} /> {f}</li>)}
          </ul>
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => startCheckout('monthly')} disabled={Boolean(busy) || (premium && subscription?.interval === 'monthly')}>
            {busy === 'monthly' ? <><Spinner small /> Opening secure checkout…</> : premium && subscription?.interval === 'monthly' ? <><Icon name="check" size={17} /> Current plan</> : <>Choose monthly <Icon name="arrowRight" size={16} /></>}
          </button>
        </div>

        <div className="plan-card card">
          <span className="plan-badge"><Icon name="crown" size={15} /> Best value — save 33%</span>
          <div className="plan-head">
            <p className="eyebrow">Premium · annual</p>
            <h2>A whole year of eating</h2>
            <div className="price-amount"><span>{fmt(annual)}</span><em>AUD / year</em></div>
            <p className="muted small">Works out to {money((annual.amount / 100 / 12))} a month.</p>
          </div>
          <ul className="plan-features">
            {PREMIUM_FEATURES.map((f) => <li key={f}><Icon name="check" size={16} /> {f}</li>)}
          </ul>
          <button type="button" className="btn btn-forest btn-lg btn-block" onClick={() => startCheckout('annual')} disabled={Boolean(busy) || (premium && subscription?.interval === 'annual')}>
            {busy === 'annual' ? <><Spinner small /> Opening secure checkout…</> : premium && subscription?.interval === 'annual' ? <><Icon name="check" size={17} /> Current plan</> : <>Choose annual <Icon name="arrowRight" size={16} /></>}
          </button>
        </div>
      </section>

      {premium ? (
        <section className="card manage-card">
          <div>
            <h3>Manage your subscription</h3>
            <p className="muted small">
              {subscription.interval === 'annual' ? 'Annual' : 'Monthly'} Premium
              {subscription.currentPeriodEnd ? ` · renews ${new Date(subscription.currentPeriodEnd).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}
              {subscription.cancelAtPeriodEnd ? ' · set to cancel at period end' : ''}
            </p>
          </div>
          {subscription.cancelAtPeriodEnd ? (
            <span className="chip subtle">Cancels at period end</span>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={cancel} disabled={busy === 'cancel'}>
              {busy === 'cancel' ? <><Spinner small /> Cancel…</> : 'Cancel subscription'}
            </button>
          )}
        </section>
      ) : null}

      {!paymentsConfigured ? (
        <p className="notice"><Icon name="info" size={15} /> Card payments are not connected yet. Add STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET in Settings → Environment variables and checkout will work here right away.</p>
      ) : (
        <p className="fine-print center"><Icon name="lock" size={13} /> Payments are processed securely by Stripe. We never see or store your card details.</p>
      )}
      <EstimateNote>Nutrition and cost figures across MealMate AI are estimates and not medical or financial advice.</EstimateNote>
    </div>
  );
}
