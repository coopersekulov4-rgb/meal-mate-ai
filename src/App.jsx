import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { useApp } from './state/AppContext.jsx';
import { FullLoader } from './components/ui.jsx';
import Landing from './pages/Landing.jsx';
import { LoginPage, SignupPage } from './pages/Auth.jsx';
import Onboarding from './pages/Onboarding.jsx';
import AppLayout from './components/AppLayout.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Planner from './pages/Planner.jsx';
import Recipes from './pages/Recipes.jsx';
import Grocery from './pages/Grocery.jsx';
import Assistant from './pages/Assistant.jsx';
import Subscription from './pages/Subscription.jsx';
import Settings from './pages/Settings.jsx';

function RequireUser({ children }) {
  const { loading, user } = useApp();
  if (loading) return <FullLoader />;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function RequireProfile({ children }) {
  const { profile } = useApp();
  if (!profile) return <Navigate to="/onboarding" replace />;
  return children;
}

function NotFound() {
  return (
    <div className="notfound">
      <h1>That page wandered off.</h1>
      <p>Let’s get you back to something delicious.</p>
      <Link to="/" className="btn btn-primary">Back to home</Link>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/onboarding" element={<RequireUser><Onboarding /></RequireUser>} />
      <Route path="/app" element={<RequireUser><RequireProfile><AppLayout /></RequireProfile></RequireUser>}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="planner" element={<Planner />} />
        <Route path="recipes" element={<Recipes />} />
        <Route path="grocery" element={<Grocery />} />
        <Route path="assistant" element={<Assistant />} />
        <Route path="subscription" element={<Subscription />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
