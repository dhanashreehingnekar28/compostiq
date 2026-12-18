import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { useApp } from './context/AppContext.jsx';
import { roleHome } from './lib/format.js';
import { Spinner } from './components/ui/index.jsx';
import { AppShell } from './components/AppShell.jsx';
import { LandingPage } from './pages/Landing.jsx';
import {
  ForgotPasswordPage, LoginPage, PassportPage, RegisterPage, ResetPasswordPage, StatusPage,
} from './pages/AuthPages.jsx';
import { ResidentHome, ResidentDeposits, ResidentShop, ResidentDryWaste } from './pages/ResidentPages.jsx';
import { OperatorDashboard, OperatorControls, OperatorDeposits, OperatorBatches } from './pages/OperatorPages.jsx';
import { SocietyOverview, SocietyUnits, SocietyResidents, SocietyStore, SocietyOrders } from './pages/SocietyPages.jsx';
import { BuyerShop, BuyerOrders, BuyerProfile } from './pages/BuyerPages.jsx';
import { PlatformOverview, PlatformNetwork, PlatformUsers, PlatformMarketplace, PlatformSystem } from './pages/PlatformPages.jsx';

function FullScreenLoader() {
  return (
    <div className="grid min-h-screen place-items-center" style={{ background: 'var(--bg)' }}>
      <Spinner label="Checking your session" />
    </div>
  );
}

/** Signed-in users never see the public landing page; they go to their role dashboard. */
function LandingRoute() {
  const { user, ready } = useAuth();
  if (!ready) return <FullScreenLoader />;
  if (user) return <Navigate to={roleHome(user.role)} replace />;
  return <LandingPage />;
}

/** Route guard: authentication first, then role. Server still enforces every request. */
function Protected({ roles, children }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <FullScreenLoader />;
  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  if (roles && !roles.includes(user.role)) return <StatusPage code={403} />;
  return children;
}

function RoleHomeRedirect() {
  const { user } = useAuth();
  return <Navigate to={roleHome(user.role)} replace />;
}

/** Session-expired listener lives here so any API 401 can bounce the user to sign in. */
function SessionWatcher() {
  const { ready, clearLocalSession } = useAuth();
  const { toast } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    const onExpired = () => {
      clearLocalSession();
      const here = location.pathname;
      if (here.startsWith('/app')) {
        toast('Your session expired. Please sign in again.', 'info');
        navigate(`/login?next=${encodeURIComponent(here + location.search)}`, { replace: true });
      }
    };
    window.addEventListener('ciq:session-expired', onExpired);
    return () => window.removeEventListener('ciq:session-expired', onExpired);
  }, [clearLocalSession, toast, navigate, location.pathname, location.search]);
  return null;
}

export default function App() {
  return (
    <>
      <SessionWatcher />
      <Routes>
        <Route path="/" element={<LandingRoute />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/passport/:token" element={<PassportPage />} />

        <Route path="/app" element={<Protected><AppShell /></Protected>}>
          <Route index element={<RoleHomeRedirect />} />

          {/* Resident */}
          <Route path="home" element={<Protected roles={['resident']}><ResidentHome /></Protected>} />
          <Route path="deposits" element={
            <Protected roles={['resident', 'operator']}>
              <RoleSpecific resident={<ResidentDeposits />} operator={<OperatorDeposits />} />
            </Protected>
          } />
          <Route path="shop" element={
            <Protected roles={['resident', 'buyer']}>
              <RoleSpecific resident={<ResidentShop />} buyer={<BuyerShop />} />
            </Protected>
          } />
          <Route path="dry-waste" element={<Protected roles={['resident']}><ResidentDryWaste /></Protected>} />

          {/* Operator */}
          <Route path="dashboard" element={<Protected roles={['operator']}><OperatorDashboard /></Protected>} />
          <Route path="controls" element={<Protected roles={['operator']}><OperatorControls /></Protected>} />
          <Route path="batches" element={<Protected roles={['operator']}><OperatorBatches /></Protected>} />

          {/* Society Administrator */}
          <Route path="overview" element={
            <Protected roles={['society_admin', 'platform_admin']}>
              <RoleSpecific society_admin={<SocietyOverview />} platform_admin={<PlatformOverview />} />
            </Protected>
          } />
          <Route path="units" element={<Protected roles={['society_admin']}><SocietyUnits /></Protected>} />
          <Route path="residents" element={<Protected roles={['society_admin']}><SocietyResidents /></Protected>} />
          <Route path="store" element={<Protected roles={['society_admin']}><SocietyStore /></Protected>} />
          <Route path="orders" element={
            <Protected roles={['society_admin', 'buyer']}>
              <RoleSpecific society_admin={<SocietyOrders />} buyer={<BuyerOrders />} />
            </Protected>
          } />

          {/* Buyer */}
          <Route path="profile" element={<Protected roles={['buyer']}><BuyerProfile /></Protected>} />

          {/* Platform Administrator */}
          <Route path="network" element={<Protected roles={['platform_admin']}><PlatformNetwork /></Protected>} />
          <Route path="users" element={<Protected roles={['platform_admin']}><PlatformUsers /></Protected>} />
          <Route path="marketplace" element={<Protected roles={['platform_admin']}><PlatformMarketplace /></Protected>} />
          <Route path="system" element={<Protected roles={['platform_admin']}><PlatformSystem /></Protected>} />

          <Route path="*" element={<StatusPage code={404} />} />
        </Route>

        <Route path="/403" element={<StatusPage code={403} />} />
        <Route path="*" element={<StatusPage code={404} />} />
      </Routes>
    </>
  );
}

function RoleSpecific({ resident, operator, society_admin, buyer, platform_admin }) {
  const { user } = useAuth();
  const map = { resident, operator, society_admin, buyer, platform_admin };
  const el = map[user?.role];
  return el || <StatusPage code={403} />;
}
