import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, Leaf, Loader2, LockKeyhole, Moon, Recycle, ShieldCheck, Sparkles, Sun, QrCode,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useApp } from '../context/AppContext.jsx';
import { get, post, errorMessage } from '../lib/api.js';
import { useAsync, useDocumentTitle } from '../lib/hooks.js';
import { roleHome, roleLabel } from '../lib/format.js';
import { Button, Field, InlineAlert, Spinner } from '../components/ui/index.jsx';
import { Logo } from '../components/AppShell.jsx';
import { PassportView } from '../components/PassportView.jsx';

/* --------------------------- Shared auth layout -------------------------- */
function BrandPanel() {
  const reduce = useReducedMotion();
  const chips = [
    { icon: Recycle, label: 'Weigh every deposit' },
    { icon: Sparkles, label: 'Explainable estimates' },
    { icon: QrCode, label: 'QR passport per bag' },
    { icon: ShieldCheck, label: 'Operator-approved harvest' },
  ];
  return (
    <div className="hero-shell relative hidden overflow-hidden rounded-[34px] lg:flex lg:w-[47%] xl:w-1/2">
      <div className="grid-bg-dark absolute inset-0 opacity-60" aria-hidden="true" />
      <div className="pointer-events-none absolute -left-28 top-10 h-96 w-96 rounded-full opacity-30 blur-3xl" style={{ background: '#a9e53f' }} aria-hidden="true" />
      <div className="pointer-events-none absolute -right-24 bottom-0 h-[28rem] w-[28rem] rounded-full opacity-30 blur-3xl" style={{ background: '#2f9a5f' }} aria-hidden="true" />
      <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-40" viewBox="0 0 600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        {[120, 220, 320, 420].map((r, i) => (
          <motion.circle
            key={r}
            cx="470"
            cy="710"
            r={r}
            fill="none"
            stroke="rgba(169, 229, 63, 0.22)"
            strokeWidth="1.2"
            strokeDasharray="4 8"
            initial={reduce ? false : { pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ duration: 1.1, delay: 0.15 * i, ease: 'easeOut' }}
          />
        ))}
        <motion.path
          d="M-40 190 C 150 130, 260 260, 620 170"
          fill="none"
          stroke="rgba(169,229,63,0.3)"
          strokeWidth="1.5"
          strokeDasharray="6 10"
          animate={reduce ? undefined : { strokeDashoffset: [0, -32] }}
          transition={{ duration: 3.5, repeat: Infinity, ease: 'linear' }}
        />
      </svg>

      <div className="relative z-10 flex w-full flex-col justify-between p-9 xl:p-12">
        <Link to="/" className="inline-flex w-fit items-center gap-2.5 rounded-2xl text-white" aria-label="CompostIQ home">
          <span className="grid h-11 w-11 place-items-center rounded-2xl" style={{ background: 'var(--accent)', color: '#17361a', boxShadow: '0 16px 28px -14px rgba(169,229,63,0.65)' }}>
            <svg width="23" height="23" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M16 4c6 4 9 9 9 14a9 9 0 0 1-18 0c0-5 3-10 9-14Z" fill="currentColor" /><path d="M16 10v13M16 16l4-3.5M16 20l-4-3.5" stroke="#17361a" strokeWidth="2" strokeLinecap="round" /></svg>
          </span>
          <span className="font-heading text-[1.35rem] font-bold tracking-tight">Compost<span style={{ color: 'var(--accent)' }}>IQ</span></span>
        </Link>

        <div className="max-w-lg">
          <p className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em]" style={{ background: 'rgba(169,229,63,0.14)', color: '#d8f9a0', border: '1px solid rgba(169,229,63,0.28)' }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--accent)' }} /> Smart-bin composting platform
          </p>
          <h1 className="mt-5 font-heading text-3xl font-semibold leading-[1.08] text-white xl:text-[2.6rem]">
            From every wet-waste deposit to a <span className="text-gradient-lime">traced, trusted bag of compost.</span>
          </h1>
          <p className="mt-4 text-sm leading-relaxed" style={{ color: 'var(--on-ink-soft)' }}>
            Residents deposit, the bin weighs and logs it, sensors track temperature and moisture, and an operator inspects every batch before harvest. Packed bags carry a QR compost passport.
          </p>

          <div className="mt-8 grid grid-cols-2 gap-3">
            {chips.map((c, i) => (
              <motion.div
                key={c.label}
                initial={reduce ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.14 + i * 0.09, duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                className="flex items-center gap-2.5 rounded-2xl px-4 py-3.5 text-xs font-semibold text-white transition-colors duration-200 hover:bg-white/[0.14]"
                style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.13)', backdropFilter: 'blur(8px)' }}
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ background: 'rgba(169,229,63,0.16)', color: 'var(--accent)' }}><c.icon size={15} aria-hidden="true" /></span>
                {c.label}
              </motion.div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--on-ink-muted)' }}>
          <span className="rounded-full px-3 py-1.5" style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)' }}>Access token kept in memory</span>
          <span className="rounded-full px-3 py-1.5" style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)' }}>Refresh token in an httpOnly cookie</span>
          <span className="rounded-full px-3 py-1.5" style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)' }}>Role checks on the server</span>
        </div>
      </div>
    </div>
  );
}

export function AuthLayout({ children, title, subtitle }) {
  const { theme, toggleTheme, publicConfig } = useApp();
  const reduce = useReducedMotion();
  useDocumentTitle(title);
  return (
    <div className="flex min-h-screen lg:gap-3 lg:p-3" style={{ background: 'var(--bg)' }}>
      <BrandPanel />
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-3 px-4 py-4 sm:px-8">
          <div className="lg:hidden"><Logo /></div>
          <div className="hidden lg:block" />
          <div className="flex items-center gap-2">
            <Link to="/" className="btn btn-ghost btn-sm"><ArrowLeft size={14} aria-hidden="true" /> Home</Link>
            <button type="button" onClick={toggleTheme} className="btn btn-ghost btn-icon" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>
              {theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
            </button>
          </div>
        </div>
        <main className="flex flex-1 items-center justify-center px-4 pb-10 pt-2 sm:px-8">
          <motion.div
            className="w-full max-w-md"
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="mb-7">
              <span className="eyebrow">{publicConfig.demoMode ? 'Demo mode · sample workspace' : 'Welcome to CompostIQ'}</span>
              <h1 className="mt-2 font-heading text-[1.9rem] font-semibold leading-[1.08] sm:text-[2.2rem]">{title}</h1>
              {subtitle ? <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--muted)' }}>{subtitle}</p> : null}
            </div>
            {children}
            {publicConfig.demoMode ? (
              <p className="mt-6 rounded-2xl px-4 py-2.5 text-center text-[11px]" style={{ background: 'var(--surface-2)', color: 'var(--muted)', border: '1px solid var(--border)' }}>
                Demo mode is on. Seeded sample accounts and data are for demonstration only.
              </p>
            ) : null}
          </motion.div>
        </main>
      </div>
    </div>
  );
}

function PasswordInput({ id, value, onChange, placeholder = '••••••••', autoComplete = 'current-password', invalid }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        className="input !pr-11"
        type={show ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-invalid={invalid || undefined}
        required
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg"
        style={{ color: 'var(--muted)' }}
        aria-label={show ? 'Hide password' : 'Show password'}
        aria-pressed={show}
      >
        {show ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
      </button>
    </div>
  );
}

/* --------------------------------- Login -------------------------------- */
const ROLE_ICONS = { resident: Recycle, operator: Sparkles, society_admin: ShieldCheck, buyer: Leaf, platform_admin: LockKeyhole };

export function LoginPage() {
  const { user, ready, login, demoLogin } = useAuth();
  const { toast } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const nextPath = params.get('next');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErr, setFieldErr] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(null);
  const [demo, setDemo] = useState(null);

  useEffect(() => {
    let cancelled = false;
    get('/auth/demo-accounts', { auth: false })
      .then((d) => { if (!cancelled && d?.demoMode) setDemo(d); })
      .catch(() => { /* demo mode off */ });
    return () => { cancelled = true; };
  }, []);

  if (ready && user) {
    const target = nextPath && nextPath.startsWith('/app') ? nextPath : roleHome(user.role);
    return <Navigate to={target} replace />;
  }

  const destination = (u) => (nextPath && nextPath.startsWith('/app') ? nextPath : roleHome(u.role));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const fe = {};
    if (identifier.trim().length < 3) fe.identifier = 'Enter your phone number or email.';
    if (!password) fe.password = 'Enter your password.';
    setFieldErr(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    try {
      const u = await login(identifier.trim(), password);
      toast(`Welcome back, ${u.name}.`, 'success');
      navigate(destination(u), { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const runDemo = async (role) => {
    setError('');
    setDemoBusy(role);
    try {
      const u = await demoLogin(role);
      toast(`Signed in as demo ${roleLabel(u.role)} (${u.name}).`, 'success');
      navigate(destination(u), { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDemoBusy(null);
    }
  };

  return (
    <AuthLayout title="Welcome back" subtitle="Sign in with your phone number or email and password.">
      <form onSubmit={submit} noValidate className="card card-pad space-y-4">
        <Field label="Phone or email" htmlFor="login-id" error={fieldErr.identifier}>
          <input
            id="login-id"
            className="input"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="e.g. 9876500001"
            autoComplete="username"
            autoFocus
            aria-invalid={Boolean(fieldErr.identifier) || undefined}
          />
        </Field>
        <Field label="Password" htmlFor="login-pw" error={fieldErr.password}>
          <PasswordInput id="login-pw" value={password} onChange={(e) => setPassword(e.target.value)} invalid={Boolean(fieldErr.password)} />
        </Field>
        {error ? <InlineAlert tone="danger" role="alert">{error}</InlineAlert> : null}
        <Button type="submit" size="lg" className="w-full" loading={busy} iconRight={ArrowRight}>Sign in</Button>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <Link to="/forgot-password" className="link">Forgot password?</Link>
          <span style={{ color: 'var(--muted)' }}>New here? <Link to="/register" className="link">Create an account</Link></span>
        </div>
      </form>

      {demo ? (
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="eyebrow">Demo accounts{demo.password ? ` · password ${demo.password}` : ''}</p>
            <span className="badge badge-lime">DEMO_MODE</span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {(demo.accounts || []).map((a, i) => {
              const Icon = ROLE_ICONS[a.role] || Leaf;
              return (
                <motion.button
                  key={a.role}
                  type="button"
                  onClick={() => runDemo(a.role)}
                  disabled={Boolean(demoBusy)}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.04 * i, duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.98 }}
                  className="card-soft flex items-center gap-2.5 p-3 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface)] disabled:opacity-60"
                  style={{ boxShadow: 'var(--shadow-sm)' }}
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}>
                    {demoBusy === a.role ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Icon size={16} aria-hidden="true" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold leading-snug">{a.label}</span>
                    <span className="block truncate text-[11px]" style={{ color: 'var(--muted)' }}>{a.name} · {a.hint}</span>
                  </span>
                  <ArrowRight size={14} className="shrink-0" style={{ color: 'var(--muted)' }} aria-hidden="true" />
                </motion.button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px]" style={{ color: 'var(--muted)' }}>
            Demo buttons appear only while DEMO_MODE is on. They sign in to seeded sample accounts.
          </p>
        </div>
      ) : null}
    </AuthLayout>
  );
}

/* -------------------------------- Register ------------------------------- */
const EMPTY_ADDRESS = { label: 'Delivery address', line1: '', line2: '', city: '', state: '', pincode: '' };

export function RegisterPage() {
  const { user, ready, register } = useAuth();
  const { toast } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [role, setRole] = useState(params.get('role') === 'buyer' ? 'buyer' : 'resident');
  const [form, setForm] = useState({ name: '', phone: '', email: '', password: '', confirm: '', societyCode: '', organisation: '' });
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [fieldErr, setFieldErr] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (ready && user) return <Navigate to={roleHome(user.role)} replace />;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const fe = {};
    if (form.name.trim().length < 2) fe.name = 'Enter your full name.';
    if (!/^\+?\d{10,15}$/.test(form.phone.replace(/[\s-]/g, ''))) fe.phone = 'Enter a 10–15 digit phone number.';
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) fe.email = 'Enter a valid email or leave it blank.';
    if (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) fe.password = 'At least 8 characters with a letter and a number.';
    if (form.confirm !== form.password) fe.confirm = 'Passwords do not match.';
    if (role === 'resident') {
      if (form.societyCode.trim().length < 3) fe.societyCode = 'Ask your Society Administrator for the join code.';
    } else {
      if (form.organisation.trim().length < 2) fe.organisation = 'Organisation is required for a buyer account.';
      if (address.line1.trim().length < 3) fe.line1 = 'Enter the delivery address.';
      if (address.city.trim().length < 2) fe.city = 'Enter the city.';
    }
    setFieldErr(fe);
    if (Object.keys(fe).length) return;

    const payload = {
      role,
      name: form.name.trim(),
      phone: form.phone.trim(),
      email: form.email.trim() || undefined,
      password: form.password,
    };
    if (role === 'resident') payload.societyCode = form.societyCode.trim().toUpperCase();
    else {
      payload.organisation = form.organisation.trim();
      payload.address = { ...address, line1: address.line1.trim(), line2: address.line2.trim(), city: address.city.trim(), state: address.state.trim(), pincode: address.pincode.trim() };
    }
    setBusy(true);
    try {
      const u = await register(payload);
      toast(role === 'resident' ? `Account created. Welcome to ${u.society?.name || 'your society'}.` : 'Buyer account created.', 'success');
      navigate(roleHome(u.role), { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const loginHref = `/login${params.get('bin') ? `?next=${encodeURIComponent(`/app/home?bin=${params.get('bin')}`)}` : ''}`;

  return (
    <AuthLayout title="Create your account" subtitle="Public sign-up is limited to Resident and Buyer accounts. Operator and administrator accounts are created by an administrator.">
      <form onSubmit={submit} noValidate className="card card-pad space-y-4">
        <fieldset>
          <legend className="label">I am signing up as</legend>
          <div className="grid grid-cols-2 gap-2">
            {[
              { value: 'resident', title: 'Resident', desc: 'Deposit wet waste, earn share-back, buy compost' },
              { value: 'buyer', title: 'Buyer', desc: 'Buy cured compost from verified societies' },
            ].map((r) => (
              <button
                key={r.value}
                type="button"
                onClick={() => { setRole(r.value); setFieldErr({}); setError(''); }}
                aria-pressed={role === r.value}
                className="card-soft p-3 text-left transition-colors"
                style={role === r.value ? { borderColor: 'var(--brand)', boxShadow: '0 0 0 1px var(--brand)' } : undefined}
              >
                <span className="block text-sm font-semibold" style={{ color: role === r.value ? 'var(--brand)' : 'var(--text)' }}>{r.title}</span>
                <span className="mt-0.5 block text-[11px] leading-snug" style={{ color: 'var(--muted)' }}>{r.desc}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name" htmlFor="reg-name" error={fieldErr.name} className="sm:col-span-2">
            <input id="reg-name" className="input" value={form.name} onChange={set('name')} autoComplete="name" placeholder="e.g. Asha Rao" />
          </Field>
          <Field label="Phone number" htmlFor="reg-phone" error={fieldErr.phone}>
            <input id="reg-phone" className="input" value={form.phone} onChange={set('phone')} autoComplete="tel" inputMode="tel" placeholder="10-digit mobile number" />
          </Field>
          <Field label="Email (optional)" htmlFor="reg-email" error={fieldErr.email}>
            <input id="reg-email" type="email" className="input" value={form.email} onChange={set('email')} autoComplete="email" placeholder="name@example.com" />
          </Field>

          {role === 'resident' ? (
            <Field label="Society join code" htmlFor="reg-code" error={fieldErr.societyCode} hint="Your Society Administrator gives you this code." className="sm:col-span-2">
              <input id="reg-code" className="input uppercase" value={form.societyCode} onChange={set('societyCode')} autoComplete="off" placeholder="e.g. GREENMEADOWS" />
            </Field>
          ) : (
            <Field label="Organisation" htmlFor="reg-org" error={fieldErr.organisation} className="sm:col-span-2">
              <input id="reg-org" className="input" value={form.organisation} onChange={set('organisation')} autoComplete="organization" placeholder="Nursery, landscaper, business or household name" />
            </Field>
          )}

          <Field label="Password" htmlFor="reg-pw" error={fieldErr.password} hint="8+ characters with at least one letter and one number." className="sm:col-span-2">
            <PasswordInput id="reg-pw" value={form.password} onChange={set('password')} autoComplete="new-password" invalid={Boolean(fieldErr.password)} />
          </Field>
          <Field label="Confirm password" htmlFor="reg-pw2" error={fieldErr.confirm} className="sm:col-span-2">
            <PasswordInput id="reg-pw2" value={form.confirm} onChange={set('confirm')} autoComplete="new-password" invalid={Boolean(fieldErr.confirm)} />
          </Field>
        </div>

        {role === 'buyer' ? (
          <div className="card-soft space-y-3 p-3">
            <p className="text-xs font-semibold">Delivery address</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Address line 1" htmlFor="reg-line1" error={fieldErr.line1} className="sm:col-span-2">
                <input id="reg-line1" className="input" value={address.line1} onChange={(e) => setAddress((a) => ({ ...a, line1: e.target.value }))} autoComplete="address-line1" placeholder="Flat / building / street" />
              </Field>
              <Field label="Address line 2" htmlFor="reg-line2" className="sm:col-span-2">
                <input id="reg-line2" className="input" value={address.line2} onChange={(e) => setAddress((a) => ({ ...a, line2: e.target.value }))} autoComplete="address-line2" placeholder="Area or landmark (optional)" />
              </Field>
              <Field label="City" htmlFor="reg-city" error={fieldErr.city}>
                <input id="reg-city" className="input" value={address.city} onChange={(e) => setAddress((a) => ({ ...a, city: e.target.value }))} autoComplete="address-level2" />
              </Field>
              <Field label="State" htmlFor="reg-state">
                <input id="reg-state" className="input" value={address.state} onChange={(e) => setAddress((a) => ({ ...a, state: e.target.value }))} autoComplete="address-level1" />
              </Field>
              <Field label="PIN code" htmlFor="reg-pin">
                <input id="reg-pin" className="input" value={address.pincode} onChange={(e) => setAddress((a) => ({ ...a, pincode: e.target.value }))} autoComplete="postal-code" inputMode="numeric" />
              </Field>
            </div>
          </div>
        ) : null}

        {error ? <InlineAlert tone="danger" role="alert">{error}</InlineAlert> : null}
        <Button type="submit" size="lg" className="w-full" loading={busy} iconRight={ArrowRight}>Create account</Button>
        <p className="text-center text-xs" style={{ color: 'var(--muted)' }}>
          Already have an account? <Link to={loginHref} className="link">Sign in</Link>
        </p>
      </form>
    </AuthLayout>
  );
}

/* ----------------------------- Forgot password --------------------------- */
export function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [fieldErr, setFieldErr] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setResult(null);
    if (identifier.trim().length < 3) { setFieldErr('Enter your phone number or email.'); return; }
    setFieldErr('');
    setBusy(true);
    try {
      const data = await post('/auth/forgot-password', { identifier: identifier.trim() }, { auth: false });
      setResult(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Reset your password" subtitle="We create a single-use link that expires in 15 minutes.">
      <form onSubmit={submit} noValidate className="card card-pad space-y-4">
        <Field label="Phone or email" htmlFor="fp-id" error={fieldErr} hint="Use the phone number or email on your account.">
          <input id="fp-id" className="input" value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" placeholder="e.g. 9876500001" autoFocus />
        </Field>
        {error ? <InlineAlert tone="danger" role="alert">{error}</InlineAlert> : null}
        <Button type="submit" size="lg" className="w-full" loading={busy}>Create reset link</Button>
        <p className="text-center text-xs" style={{ color: 'var(--muted)' }}>
          Remembered it? <Link to="/login" className="link">Back to sign in</Link>
        </p>
      </form>

      {result ? (
        <div className="mt-4 space-y-3">
          <InlineAlert tone="success" icon={CheckCircle2}>{result.message} The link can be used once and expires in 15 minutes.</InlineAlert>
          {result.devResetUrl ? (
            <div className="card-soft p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge badge-lime">Demo mode</span>
                <span className="text-xs font-semibold">Reset link</span>
              </div>
              <p className="mt-1.5 text-xs" style={{ color: 'var(--muted)' }}>
                In production this link is sent by your chosen channel. In this local demo it is shown here (and logged to the server console).
              </p>
              <Link to={result.devResetUrl.replace(/^https?:\/\/[^/]+/, '')} className="btn btn-primary btn-sm mt-3">Open reset link <ArrowRight size={14} aria-hidden="true" /></Link>
            </div>
          ) : null}
        </div>
      ) : null}
    </AuthLayout>
  );
}

/* ------------------------------ Reset password --------------------------- */
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const { toast } = useApp();
  const [form, setForm] = useState({ password: '', confirm: '' });
  const [fieldErr, setFieldErr] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const fe = {};
    if (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) fe.password = 'At least 8 characters with a letter and a number.';
    if (form.confirm !== form.password) fe.confirm = 'Passwords do not match.';
    setFieldErr(fe);
    if (Object.keys(fe).length) return;
    if (!token) { setError('This page needs a reset link. Request a new one from “Forgot password”.'); return; }
    setBusy(true);
    try {
      await post('/auth/reset-password', { token, password: form.password }, { auth: false });
      setDone(true);
      toast('Password reset. Sign in with your new password.', 'success');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title="Choose a new password" subtitle="Resetting your password signs out every existing session.">
      {done ? (
        <div className="card card-pad space-y-4 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl" style={{ background: 'var(--ok-soft)', color: 'var(--ok)' }}><CheckCircle2 size={28} aria-hidden="true" /></span>
          <div>
            <h2 className="h2">Password updated</h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>Your reset link has been used and can no longer be reused.</p>
          </div>
          <Button size="lg" className="w-full" onClick={() => navigate('/login', { replace: true })} iconRight={ArrowRight}>Go to sign in</Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="card card-pad space-y-4">
          {!token ? <InlineAlert tone="warn">No reset token was found in this link. Request a new link from the Forgot password page.</InlineAlert> : null}
          <Field label="New password" htmlFor="rp-pw" error={fieldErr.password} hint="8+ characters with at least one letter and one number.">
            <PasswordInput id="rp-pw" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} autoComplete="new-password" invalid={Boolean(fieldErr.password)} />
          </Field>
          <Field label="Confirm new password" htmlFor="rp-pw2" error={fieldErr.confirm}>
            <PasswordInput id="rp-pw2" value={form.confirm} onChange={(e) => setForm((f) => ({ ...f, confirm: e.target.value }))} autoComplete="new-password" invalid={Boolean(fieldErr.confirm)} />
          </Field>
          {error ? <InlineAlert tone="danger" role="alert">{error}</InlineAlert> : null}
          <Button type="submit" size="lg" className="w-full" loading={busy}>Set new password</Button>
          <p className="text-center text-xs" style={{ color: 'var(--muted)' }}>
            Link expired? <Link to="/forgot-password" className="link">Request a new one</Link>
          </p>
        </form>
      )}
    </AuthLayout>
  );
}

/* --------------------------- Public passport page ------------------------ */
export function PassportPage() {
  const { token: routeToken } = useParams();
  const [params] = useSearchParams();
  const token = routeToken || params.get('token') || '';
  const { theme, toggleTheme } = useApp();
  const { data, loading, error, reload } = useAsync(() => get(`/public/passport/${encodeURIComponent(token)}`, { auth: false }), [token]);
  useDocumentTitle('Compost passport');

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg)' }}>
      <header className="sticky top-0 z-20" style={{ background: 'color-mix(in srgb, var(--surface) 88%, transparent)', backdropFilter: 'blur(12px)', borderBottom: '1px solid var(--border)' }}>
        <div className="page-wrap flex h-14 items-center justify-between gap-3">
          <Logo />
          <div className="flex items-center gap-1.5">
            <Link to="/" className="btn btn-ghost btn-sm">Home</Link>
            <button type="button" onClick={toggleTheme} className="btn btn-ghost btn-icon" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>
              {theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>
      <main className="page-wrap max-w-5xl py-6">
        {loading ? <div className="card card-pad"><Spinner label="Loading compost passport" /></div> : null}
        {error ? (
          <div className="card card-pad text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl" style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}><QrCode size={26} aria-hidden="true" /></span>
            <h1 className="h2 mt-3">Passport not found</h1>
            <p className="mx-auto mt-1 max-w-md text-sm" style={{ color: 'var(--muted)' }}>{errorMessage(error)} Check that you scanned the full QR code on the bag label.</p>
            <Button variant="secondary" className="mt-4" onClick={reload}>Try again</Button>
          </div>
        ) : null}
        {data?.passport ? (
          <div className="card card-pad sm:p-6">
            <PassportView passport={data.passport} />
          </div>
        ) : null}
      </main>
    </div>
  );
}

/* --------------------------- 403 / 404 pages ----------------------------- */
export function StatusPage({ code = 404 }) {
  const { user, ready } = useAuth();
  const notFound = code === 404;
  useDocumentTitle(notFound ? 'Page not found' : 'Access denied');
  return (
    <div className="grid min-h-screen place-items-center px-4 py-10" style={{ background: 'var(--bg)' }}>
      <div className="w-full max-w-lg text-center">
        <Logo to={user ? roleHome(user.role) : '/'} />
        <p className="mt-8 font-heading text-7xl font-bold" style={{ color: 'var(--brand)' }}>{notFound ? '404' : '403'}</p>
        <h1 className="mt-2 font-heading text-2xl font-semibold">{notFound ? 'We could not find that page' : 'You do not have access to this page'}</h1>
        <p className="mx-auto mt-2 max-w-md text-sm" style={{ color: 'var(--muted)' }}>
          {notFound
            ? 'The link may be old, or the page may have moved. Try your dashboard or head back to the home page.'
            : 'Your account role does not include this area. Each role sees only its own tabs; access is also enforced on the server.'}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {ready && user ? <Button onClick={() => window.location.assign(roleHome(user.role))}>Go to my dashboard</Button> : <Button onClick={() => window.location.assign('/login')}>Sign in</Button>}
          <Button variant="secondary" onClick={() => window.location.assign('/')}>Home</Button>
        </div>
      </div>
    </div>
  );
}

export { AnimatePresence, motion, useMemo };
