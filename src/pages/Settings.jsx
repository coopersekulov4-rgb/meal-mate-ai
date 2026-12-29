import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../state/AppContext.jsx';
import PreferenceForm from '../components/PreferenceForm.jsx';
import { EstimateNote, Icon, NutritionFacts, PageTitle } from '../components/ui.jsx';

export default function Settings() {
  const { user, profile, subscription, isPremium, saveProfile, pushToast, refresh } = useApp();
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState(user?.name || '');
  const [savingName, setSavingName] = useState(false);

  const handleSave = async (payload) => {
    setSaving(true);
    try {
      await saveProfile(payload);
      pushToast('Preferences saved. New plans will use them.', 'success');
    } catch (err) {
      pushToast(err.message, 'error');
    } finally { setSaving(false); }
  };

  const saveName = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSavingName(true);
    try {
      await api('/auth/name', { method: 'PATCH', body: { name: name.trim() } });
      await refresh();
      pushToast('Name updated', 'success');
    } catch (err) { pushToast(err.message, 'error'); } finally { setSavingName(false); }
  };

  const prefs = ['goal', 'activity', 'diet', 'age', 'mealsPerDay', 'weeklyBudget', 'allergies', 'intolerances', 'favorites', 'dislikes'];
  const activePrefs = prefs.filter((k) => {
    const v = profile?.[k];
    return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== '';
  });

  return (
    <div className="page settings-page fade-up">
      <PageTitle
        eyebrow="Settings"
        title="Your profile & preferences"
        text="Everything here shapes your meal plans, grocery lists and assistant answers."
      />

      <section className="settings-grid">
        <div className="card">
          <div className="card-head"><h2><Icon name="user" size={18} /> Account</h2></div>
          <form onSubmit={saveName} className="field">
            <span>Name</span>
            <div className="row gap-8">
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Your name" />
              <button type="submit" className="btn btn-outline btn-sm" disabled={savingName || !name.trim() || name.trim() === user?.name}>
                {savingName ? 'Saving…' : 'Update'}
              </button>
            </div>
          </form>
          <div className="field">
            <span>Email</span>
            <p className="readonly">{user?.email}</p>
          </div>
          <div className="field">
            <span>Membership</span>
            <p className="readonly">
              {isPremium
                ? `Premium${['annual', 'year'].includes(subscription?.interval) ? ' · Annual' : ['monthly', 'month'].includes(subscription?.interval) ? ' · Monthly' : ''}`
                : 'Free plan'}
            </p>
            <Link to="/app/subscription" className="btn btn-outline btn-sm" style={{ marginTop: 8 }}>Manage subscription</Link>
          </div>
        </div>

        <div className="card">
          <div className="card-head"><h2><Icon name="flame" size={18} /> Estimated daily targets</h2><span className="chip subtle">Estimates</span></div>
          {profile?.targets ? (
            <NutritionFacts nutrition={{ calories: profile.targets.calories, protein: profile.targets.protein, carbs: profile.targets.carbs, fat: profile.targets.fat }} />
          ) : (
            <p className="muted small">Save your preferences to see estimated daily targets.</p>
          )}
          <p className="fine-print">Estimated from your age, activity level and goal. This is general guidance, not medical advice.</p>
        </div>

        <div className="card">
          <div className="card-head"><h2><Icon name="shield" size={18} /> Your data & safety</h2></div>
          <ul className="info-list">
            <li><Icon name="check" size={15} /> Passwords are stored hashed — never in plain text.</li>
            <li><Icon name="check" size={15} /> Allergies and intolerances always filter your recipes, plans and swaps.</li>
            <li><Icon name="check" size={15} /> Your profile and plans are private to your account.</li>
            <li><Icon name="check" size={15} /> Always check packaging labels — our allergen data is a guide, not a guarantee.</li>
          </ul>
          <p className="muted small">Currently set: {activePrefs.length ? activePrefs.map((k) => `${k}: ${Array.isArray(profile[k]) ? profile[k].join(', ') || 'none' : profile[k]}`).join(' · ') : 'nothing yet'}.</p>
        </div>
      </section>

      <section className="card settings-prefs">
        <div className="card-head">
          <h2><Icon name="leaf" size={18} /> Preferences</h2>
          <span className="chip subtle">Used for every new plan</span>
        </div>
        <PreferenceForm profile={profile} onSubmit={handleSave} submitLabel={saving ? 'Saving…' : 'Save preferences'} />
      </section>

      <EstimateNote />
    </div>
  );
}
