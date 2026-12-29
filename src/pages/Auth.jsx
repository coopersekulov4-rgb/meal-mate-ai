import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon, Logo } from '../components/ui.jsx';
import { useApp } from '../state/AppContext.jsx';

export function AuthShell({ children, title, subtitle }) {
  return (
    <div className="auth-page">
      <div className="auth-art" aria-hidden="true">
        <img src="/images/grain-bowl.jpg" alt="" />
        <div className="auth-art-overlay">
          <Logo />
          <blockquote>
            “Seven days of eating, sorted before breakfast.”
            <span>MealMate AI Premium planner</span>
          </blockquote>
        </div>
      </div>
      <div className="auth-panel">
        <div className="auth-panel-inner">
          <Link to="/" className="auth-back"><Icon name="chevronLeft" size={16} /> Back to home</Link>
          <div className="auth-logo-mobile"><Logo /></div>
          <h1>{title}</h1>
          <p className="muted">{subtitle}</p>
          {children}
        </div>
      </div>
    </div>
  );
}

export function SignupPage() {
  const { user, profile, signup, pushToast } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const plan = params.get('plan');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (user) return <Navigate to={profile ? '/app/dashboard' : '/onboarding'} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await signup(form);
      pushToast('Welcome to MealMate AI! Let’s personalise your plan.', 'success');
      navigate(plan ? `/onboarding?plan=${plan}` : '/onboarding');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Create your account" subtitle="Start with a free personalised 7-day meal plan.">
      <form className="form" onSubmit={submit} noValidate>
        {error ? <div className="form-error" role="alert"><Icon name="info" size={16} /> {error}</div> : null}
        <label className="field">
          <span>First name</span>
          <input type="text" autoComplete="given-name" value={form.name} placeholder="Alex"
            onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label className="field">
          <span>Email</span>
          <input type="email" autoComplete="email" required value={form.email} placeholder="you@example.com"
            onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" autoComplete="new-password" required value={form.password} placeholder="At least 8 characters"
            onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <small>Use at least 8 characters, including a letter and a number.</small>
        </label>
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy ? 'Creating your account…' : 'Create account'} {!busy && <Icon name="arrowRight" size={17} />}
        </button>
        <p className="auth-switch">Already have an account? <Link to="/login">Log in</Link></p>
        <p className="fine-print">By creating an account you agree that nutrition values and grocery costs shown are estimates, not medical advice.</p>
      </form>
    </AuthShell>
  );
}

export function LoginPage() {
  const { user, profile, login, pushToast } = useApp();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (user) return <Navigate to={profile ? '/app/dashboard' : '/onboarding'} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await login(form);
      pushToast(`Welcome back${data.user?.name ? `, ${data.user.name}` : ''}!`, 'success');
      navigate(data.profile ? '/app/dashboard' : '/onboarding');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Welcome back" subtitle="Log in to your meal plans, grocery list and assistant.">
      <form className="form" onSubmit={submit} noValidate>
        {error ? <div className="form-error" role="alert"><Icon name="info" size={16} /> {error}</div> : null}
        <label className="field">
          <span>Email</span>
          <input type="email" autoComplete="email" required value={form.email} placeholder="you@example.com"
            onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" autoComplete="current-password" required value={form.password} placeholder="Your password"
            onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </label>
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
          {busy ? 'Logging in…' : 'Log in'} {!busy && <Icon name="arrowRight" size={17} />}
        </button>
        <p className="auth-switch">New to MealMate AI? <Link to="/signup">Create a free account</Link></p>
      </form>
    </AuthShell>
  );
}
