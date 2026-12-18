import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Cpu, Globe2, Home, KeyRound, LayoutDashboard,
  LogOut, Menu, Network, Package, Recycle, Search, Settings, ShieldCheck, ShoppingBag, ShoppingCart,
  SlidersHorizontal, Store, UserRound, Users, Wallet, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useApp } from '../context/AppContext.jsx';
import { roleLabel } from '../lib/format.js';
import { ConfirmDialog } from './ui/index.jsx';
import { CartDrawer } from './CartDrawer.jsx';
import { NotificationButton, NotificationsPanel } from './NotificationsPanel.jsx';
import { PasswordModal, PrivacyDrawer } from './Modals.jsx';
import { AssistantWidget } from './AssistantWidget.jsx';
import { useClickOutside } from '../lib/hooks.js';

export const NAV_BY_ROLE = {
  resident: [
    { to: '/app/home', label: 'Home', icon: Home },
    { to: '/app/deposits', label: 'Deposits', icon: Wallet },
    { to: '/app/shop', label: 'Shop', icon: ShoppingBag },
    { to: '/app/dry-waste', label: 'Dry Waste', icon: Recycle },
  ],
  operator: [
    { to: '/app/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/app/controls', label: 'Controls', icon: SlidersHorizontal },
    { to: '/app/deposits', label: 'Deposits', icon: ClipboardList },
    { to: '/app/batches', label: 'Batches', icon: Package },
  ],
  society_admin: [
    { to: '/app/overview', label: 'Overview', icon: LayoutDashboard },
    { to: '/app/units', label: 'Unit Monitor', icon: Cpu },
    { to: '/app/residents', label: 'Residents', icon: Users },
    { to: '/app/store', label: 'Store and Inventory', icon: Store },
    { to: '/app/orders', label: 'Orders', icon: ClipboardList },
  ],
  buyer: [
    { to: '/app/shop', label: 'Shop', icon: ShoppingBag },
    { to: '/app/orders', label: 'Orders', icon: ClipboardList },
    { to: '/app/profile', label: 'Profile', icon: UserRound },
  ],
  platform_admin: [
    { to: '/app/overview', label: 'Overview', icon: LayoutDashboard },
    { to: '/app/network', label: 'Network', icon: Network },
    { to: '/app/users', label: 'Users', icon: Users },
    { to: '/app/marketplace', label: 'Marketplace', icon: Store },
    { to: '/app/system', label: 'System', icon: Settings },
  ],
};

export function Logo({ compact = false, to = '/' }) {
  return (
    <Link to={to} className="group inline-flex items-center gap-2.5 rounded-2xl" aria-label="CompostIQ home">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105" style={{ background: 'linear-gradient(135deg, #1f613d 0%, #0f3b25 100%)', color: '#b9f05a', boxShadow: '0 12px 22px -14px rgba(12, 46, 27, 0.85)' }}>
        <svg width="22" height="22" viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path d="M16 4c6 4 9 9 9 14a9 9 0 0 1-18 0c0-5 3-10 9-14Z" fill="currentColor" />
          <path d="M16 10v13M16 16l4-3.5M16 20l-4-3.5" stroke="#0f3b25" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
      {!compact ? (
        <span className="font-heading text-[1.15rem] font-bold tracking-tight" style={{ color: 'var(--text)' }}>
          Compost<span style={{ color: 'var(--brand)' }}>IQ</span>
        </span>
      ) : null}
    </Link>
  );
}

function SidebarBody({ collapsed, onNavigate, onCollapse, scope = 'desktop' }) {
  const { user } = useAuth();
  const location = useLocation();
  const reduce = useReducedMotion();
  const items = NAV_BY_ROLE[user.role] || [];
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 px-3.5 py-4" style={{ borderBottom: '1px solid var(--border)' }}>
        <Logo compact={collapsed} to={user.role === 'resident' ? '/app/home' : user.role === 'operator' ? '/app/dashboard' : user.role === 'buyer' ? '/app/shop' : '/app/overview'} />
        {onCollapse ? (
          <button type="button" onClick={onCollapse} className="btn btn-ghost btn-icon !h-9 !w-9 hidden shrink-0 lg:inline-flex" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <ChevronRight size={17} aria-hidden="true" /> : <ChevronLeft size={17} aria-hidden="true" />}
          </button>
        ) : null}
      </div>

      <nav aria-label="Main navigation" className="scrollbar-thin flex-1 overflow-y-auto px-3 py-4">
        {!collapsed ? <p className="eyebrow mb-2.5 px-2">{roleLabel(user.role)}</p> : null}
        <ul className="space-y-1.5">
          {items.map((item) => {
            const active = location.pathname === item.to;
            return (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  onClick={onNavigate}
                  className={`nav-item ${active ? 'nav-item-active' : ''} ${collapsed ? 'justify-center !px-2' : ''}`}
                  style={active ? { background: 'transparent', color: 'var(--brand)', fontWeight: 650 } : undefined}
                  title={collapsed ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                >
                  {active && !reduce ? (
                    <motion.span
                      layoutId={`sidebar-active-${scope}`}
                      className="absolute inset-0 rounded-2xl"
                      style={{ background: 'linear-gradient(135deg, var(--brand-soft), var(--surface-2))', boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--brand) 18%, transparent)' }}
                      transition={{ type: 'spring', stiffness: 520, damping: 40 }}
                      aria-hidden="true"
                    />
                  ) : null}
                  {active && reduce ? <span className="absolute inset-0 rounded-2xl" style={{ background: 'var(--brand-soft)' }} aria-hidden="true" /> : null}
                  <item.icon size={18} className="relative z-10 shrink-0 transition-transform duration-200" aria-hidden="true" />
                  {!collapsed ? <span className="relative z-10 truncate">{item.label}</span> : <span className="relative z-10 sr-only">{item.label}</span>}
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="px-3 pb-4 pt-2" style={{ borderTop: '1px solid var(--border)' }}>
        {!collapsed ? (
          <div className="rounded-2xl p-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
            <div className="flex items-center gap-2.5">
              <span className="avatar-gradient grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold">
                {user.name?.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold leading-tight">{user.name}</p>
                <p className="truncate text-[11px] leading-tight" style={{ color: 'var(--muted)' }}>{user.society?.name || user.organisation || roleLabel(user.role)}</p>
              </div>
            </div>
            {user.householdCode ? <p className="mt-2 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ color: 'var(--muted)' }}>Household {user.householdCode}</p> : null}
          </div>
        ) : (
          <div className="avatar-gradient mx-auto grid h-10 w-10 place-items-center rounded-full text-xs font-bold" title={user.name}>
            {user.name?.slice(0, 1).toUpperCase()}
          </div>
        )}
      </div>
    </div>
  );
}

export function AppShell() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme, cart, publicConfig, toast } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const reduce = useReducedMotion();
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('ciq_sidebar') === '1'; } catch { return false; } });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [searchFocus, setSearchFocus] = useState(false);
  const profileRef = useRef(null);

  const canShop = ['resident', 'buyer'].includes(user.role);
  const items = NAV_BY_ROLE[user.role] || [];
  const current = items.find((i) => i.to === location.pathname);
  const cartCount = cart.itemCount || 0;

  useClickOutside(profileRef, () => setProfileOpen(false), profileOpen);

  useEffect(() => {
    try { localStorage.setItem('ciq_sidebar', collapsed ? '1' : '0'); } catch { /* ignore */ }
  }, [collapsed]);

  useEffect(() => {
    setMobileOpen(false);
    setNotifOpen(false);
    setProfileOpen(false);
    setSearch('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  // If a resident scans a bin QR while signed out, the login page sends them home with ?bin=...
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const bin = p.get('bin');
    if (bin && user.role === 'resident' && location.pathname !== '/app/home') {
      navigate(`/app/home?bin=${encodeURIComponent(bin)}`, { replace: true });
    }
  }, [location.search, location.pathname, user.role, navigate]);

  const searchResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => i.label.toLowerCase().includes(q));
  }, [search, items]);

  const location_ = location.pathname;
  const title = current?.label || 'Page';

  const submitSearch = (e) => {
    e.preventDefault();
    if (searchResults[0]) {
      navigate(searchResults[0].to);
      setSearch('');
      setSearchFocus(false);
    } else {
      toast(`No page matches “${search}”. Try a tab name like Shop or Batches.`, 'info');
    }
  };

  const doLogout = async () => {
    setLogoutOpen(false);
    await logout();
    navigate('/');
  };

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg)' }}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-xl focus:px-4 focus:py-2 focus:text-sm focus:font-semibold" style={{ background: 'var(--brand)', color: 'var(--brand-contrast)' }}>
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      <aside
        className="fixed inset-y-0 left-0 z-40 hidden flex-col lg:flex"
        style={{ width: collapsed ? 76 : 264, background: 'linear-gradient(180deg, var(--surface) 0%, var(--surface) 70%, var(--surface-2) 100%)', borderRight: '1px solid var(--border)', transition: reduce ? 'none' : 'width 240ms cubic-bezier(0.22, 1, 0.36, 1)' }}
      >
        <SidebarBody collapsed={collapsed} onCollapse={() => setCollapsed((c) => !c)} />
      </aside>

      {/* Mobile sidebar drawer */}
      <AnimatePresence>
        {mobileOpen ? (
          <motion.div className="fixed inset-0 z-[70] bg-black/50 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} onClick={(e) => { if (e.target === e.currentTarget) setMobileOpen(false); }}>
            <motion.aside
              className="absolute inset-y-0 left-0 flex w-[min(290px,86vw)] flex-col"
              style={{ background: 'var(--surface)', borderRight: '1px solid var(--border)', boxShadow: 'var(--shadow)' }}
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              role="dialog"
              aria-modal="true"
              aria-label="Navigation menu"
            >
              <button type="button" className="btn btn-ghost btn-icon absolute right-2 top-3 z-10" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X size={18} aria-hidden="true" /></button>
              <SidebarBody collapsed={false} scope="mobile" onNavigate={() => setMobileOpen(false)} />
            </motion.aside>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div
        className={`min-w-0 ${collapsed ? 'lg:pl-[76px]' : 'lg:pl-[264px]'} transition-[padding-left] duration-200 ease-out motion-reduce:transition-none`}
        data-sidebar={collapsed ? 'collapsed' : 'expanded'}
      >
        {/* Top bar */}
        <header className="sticky top-0 z-30" style={{ background: 'color-mix(in srgb, var(--surface) 82%, transparent)', backdropFilter: 'blur(18px) saturate(1.35)', WebkitBackdropFilter: 'blur(18px) saturate(1.35)', borderBottom: '1px solid color-mix(in srgb, var(--border) 75%, transparent)' }}>
          <div className="flex h-16 items-center gap-1.5 px-3 sm:gap-2 sm:px-4 lg:px-6">
            <button type="button" className="btn btn-ghost btn-icon lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation menu"><Menu size={19} aria-hidden="true" /></button>

            <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs md:flex" style={{ background: 'var(--surface-2)' }}>
              <Link to="/" className="hover:underline" style={{ color: 'var(--muted)' }}>CompostIQ</Link>
              <ChevronRight size={13} aria-hidden="true" style={{ color: 'var(--muted)' }} />
              <span style={{ color: 'var(--muted)' }}>{roleLabel(user.role)}</span>
              <ChevronRight size={13} aria-hidden="true" style={{ color: 'var(--muted)' }} />
              <span className="truncate font-semibold" style={{ color: 'var(--text)' }} aria-current="page">{title}</span>
            </nav>
            <span className="truncate font-heading text-[15px] font-semibold md:hidden" style={{ color: 'var(--text)' }}>{title}</span>

            <div className="flex-1" />

            <form role="search" onSubmit={submitSearch} className="relative hidden w-44 md:block xl:w-64">
              <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted)' }} aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onFocus={() => setSearchFocus(true)}
                onBlur={() => setTimeout(() => setSearchFocus(false), 120)}
                placeholder="Search pages…"
                aria-label="Search pages in your dashboard"
                className="input !rounded-full !border-transparent !py-2 !pl-9 !text-xs"
                style={{ background: 'var(--surface-2)' }}
              />
              {searchFocus ? (
                <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-2xl py-1.5" style={{ background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: 'var(--shadow)' }}>
                  {searchResults.length ? searchResults.map((r) => (
                    <button key={r.to} type="button" onMouseDown={(e) => { e.preventDefault(); navigate(r.to); setSearch(''); }} className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10">
                      <r.icon size={14} aria-hidden="true" /> {r.label}
                    </button>
                  )) : <p className="px-3 py-2 text-xs" style={{ color: 'var(--muted)' }}>No matching page. Your tabs are listed in the sidebar.</p>}
                </div>
              ) : null}
            </form>

            <NotificationButton onClick={() => setNotifOpen((o) => !o)} />

            {canShop ? (
              <button type="button" onClick={() => setCartOpen(true)} className="btn btn-ghost btn-icon relative" aria-label={cartCount ? `Cart, ${cartCount} item${cartCount === 1 ? '' : 's'}` : 'Cart'} title="Cart">
                <ShoppingCart size={18} aria-hidden="true" />
                {cartCount > 0 ? (
                  <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10px] font-bold" style={{ background: 'var(--accent)', color: '#17260c' }} aria-hidden="true">
                    {cartCount > 9 ? '9+' : cartCount}
                  </span>
                ) : null}
              </button>
            ) : null}

            <button type="button" onClick={toggleTheme} className="btn btn-ghost btn-icon" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>
              {theme === 'dark' ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" /></svg>
              )}
            </button>

            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={profileOpen}
                className="ml-0.5 flex items-center gap-2 rounded-full py-1 pl-1 pr-2.5 transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                style={{ border: '1px solid var(--border)' }}
                aria-label={`Account menu for ${user.name}`}
              >
                <span className="avatar-gradient grid h-8 w-8 place-items-center rounded-full text-xs font-bold">
                  {user.name?.slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden text-left xl:block">
                  <span className="block max-w-[120px] truncate text-xs font-semibold leading-tight">{user.name}</span>
                  <span className="block text-[10px] leading-tight" style={{ color: 'var(--muted)' }}>{roleLabel(user.role)}</span>
                </span>
                <ChevronDown size={14} className="hidden sm:block" style={{ color: 'var(--muted)' }} aria-hidden="true" />
              </button>

              <AnimatePresence>
                {profileOpen ? (
                  <motion.div
                    role="menu"
                    initial={{ opacity: 0, y: -8, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.96 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute right-0 top-[calc(100%+10px)] z-50 w-64 overflow-hidden rounded-3xl"
                    style={{ background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: 'var(--shadow)' }}
                  >
                    <div className="px-4 py-3.5" style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface-2)' }}>
                      <p className="truncate text-sm font-semibold">{user.name}</p>
                      <p className="truncate text-xs" style={{ color: 'var(--muted)' }}>{roleLabel(user.role)}{user.society?.name ? ` · ${user.society.name}` : ''}</p>
                      {user.householdCode ? <p className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>Household {user.householdCode}</p> : null}
                    </div>
                    <div className="p-1.5">
                      {user.role === 'resident' ? (
                        <button type="button" role="menuitem" className="nav-item w-full !py-2" onClick={() => { setProfileOpen(false); setPrivacyOpen(true); }}>
                          <ShieldCheck size={16} aria-hidden="true" /> Privacy &amp; data
                        </button>
                      ) : null}
                      <button type="button" role="menuitem" className="nav-item w-full !py-2" onClick={() => { setProfileOpen(false); setPwOpen(true); }}>
                        <KeyRound size={16} aria-hidden="true" /> Change password
                      </button>
                      <button type="button" role="menuitem" className="nav-item w-full !py-2" style={{ color: 'var(--danger)' }} onClick={() => { setProfileOpen(false); setLogoutOpen(true); }}>
                        <LogOut size={16} aria-hidden="true" /> Sign out
                      </button>
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <main id="main-content" className="page-wrap py-5 sm:py-7" tabIndex={-1}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={location.pathname}
              initial={reduce ? false : { opacity: 0, y: 14, scale: 0.995 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduce ? undefined : { opacity: 0, y: -6, scale: 0.995 }}
              transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
          <footer className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t pb-4 pt-5 text-[11px]" style={{ color: 'var(--muted)', borderColor: 'var(--border)' }}>
            <span>CompostIQ · {user.society?.name || (user.role === 'buyer' ? 'Marketplace buyer' : 'Platform administration')}</span>
            <span>{publicConfig.demoMode ? 'Demo mode is on — seeded sample data is labelled Demo data. ' : ''}Estimates are model-based, not measurements.</span>
          </footer>
        </main>
      </div>

      <NotificationsPanel open={notifOpen} onClose={() => setNotifOpen(false)} />
      {canShop ? <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} /> : null}
      <PasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />
      {user.role === 'resident' ? <PrivacyDrawer open={privacyOpen} onClose={() => setPrivacyOpen(false)} /> : null}
      <ConfirmDialog
        open={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        onConfirm={doLogout}
        title="Sign out?"
        message="Your refresh session will be revoked on this device."
        confirmLabel="Sign out"
      />
      <AssistantWidget pageTitle={title} />
    </div>
  );
}
