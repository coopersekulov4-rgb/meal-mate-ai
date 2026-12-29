import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Icon, Logo } from './ui.jsx';
import { useApp } from '../state/AppContext.jsx';

const NAV = [
  { to: '/app/dashboard', label: 'Dashboard', icon: 'home' },
  { to: '/app/planner', label: 'Meal planner', icon: 'calendar' },
  { to: '/app/recipes', label: 'Recipes', icon: 'book' },
  { to: '/app/grocery', label: 'Grocery list', icon: 'cart' },
  { to: '/app/assistant', label: 'AI assistant', icon: 'chat' },
  { to: '/app/settings', label: 'Settings', icon: 'settings' },
];

export default function AppLayout() {
  const { user, subscription, logout, pushToast } = useApp();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [location.pathname]);

  const premium = Boolean(subscription?.premium);

  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="App navigation">
        <div className="sidebar-head">
          <Logo small />
          <button type="button" className="icon-btn sidebar-close" onClick={() => setOpen(false)} aria-label="Close menu"><Icon name="x" size={18} /></button>
        </div>
        <nav className="sidebar-nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`}>
              <Icon name={n.icon} size={19} /> <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className={`side-plan-card ${premium ? 'premium' : ''}`}>
          <span className="side-plan-badge"><Icon name={premium ? 'crown' : 'sparkle'} size={16} /></span>
          {premium ? (
            <>
              <strong>Premium member</strong>
              <p>{subscription.cancelAtPeriodEnd ? 'Ends at the close of your billing period.' : 'Unlimited plans, swaps and assistant.'}</p>
            </>
          ) : (
            <>
              <strong>MealMate AI Free</strong>
              <p>1 new plan a week. Go Premium for unlimited plans, swaps and assistant chats.</p>
              <NavLink to="/app/subscription" className="btn btn-cream btn-sm btn-block">Upgrade <Icon name="arrowRight" size={14} /></NavLink>
            </>
          )}
          {premium ? <NavLink to="/app/subscription" className="side-plan-link">Manage subscription <Icon name="chevronRight" size={14} /></NavLink> : null}
        </div>
        <div className="sidebar-foot">
          <div className="user-chip">
            <span className="avatar">{(user?.name || user?.email || '?').slice(0, 1).toUpperCase()}</span>
            <div><strong>{user?.name}</strong><small>{user?.email}</small></div>
          </div>
          <button type="button" className="icon-btn" aria-label="Log out" title="Log out"
            onClick={async () => { await logout(); pushToast('Logged out', 'info'); navigate('/'); }}>
            <Icon name="logout" size={18} />
          </button>
        </div>
      </aside>

      {open ? <div className="sidebar-scrim" onClick={() => setOpen(false)} role="presentation" /> : null}

      <div className="app-main">
        <header className="mobile-bar">
          <button type="button" className="icon-btn" onClick={() => setOpen(true)} aria-label="Open menu"><Icon name="menu" size={22} /></button>
          <Logo small />
          <NavLink to="/app/subscription" className="plan-pill"><Icon name={premium ? 'crown' : 'sparkle'} size={14} /> {premium ? 'Premium' : 'Free'}</NavLink>
        </header>
        <main className="app-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
