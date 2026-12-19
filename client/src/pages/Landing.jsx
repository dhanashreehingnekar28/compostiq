import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion, useScroll, useSpring } from 'framer-motion';
import {
  ArrowDown, ArrowRight, ArrowUpRight, BarChart3, CheckCircle2, ChevronDown, Clock, Cpu, Droplets, FileCheck2,
  Gauge as GaugeIcon, Leaf, Lock, Menu, Moon, Package, QrCode, Recycle, Scale, ScanLine, ShieldCheck, ShoppingBag,
  SlidersHorizontal, Sparkles, Store, Sun, Thermometer, Trash2, TrendingUp, Truck, Users, X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { get, errorMessage } from '../lib/api.js';
import { useAsync, useDocumentTitle } from '../lib/hooks.js';
import { money, kg, fmtDate } from '../lib/format.js';
import { Badge, Button, DemoBadge, EstimateBadge, Spinner, Stars } from '../components/ui/index.jsx';

const NAV_LINKS = [
  { id: 'how-it-works', label: 'How it works' },
  { id: 'features', label: 'Features' },
  { id: 'shop', label: 'Shop' },
  { id: 'roles', label: 'Roles' },
  { id: 'faq', label: 'FAQ' },
];

function scrollToId(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

/* --------------------------- Floating pill nav --------------------------- */
function NavBrand({ onClick }) {
  return (
    <Link
      to="/"
      onClick={onClick}
      className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-[16px] px-3 py-2 text-white transition-transform duration-200 hover:scale-[1.02]"
      style={{ background: 'linear-gradient(135deg, #1f613d 0%, #0f3b25 100%)', boxShadow: '0 12px 24px -14px rgba(12, 46, 27, 0.9)' }}
      aria-label="CompostIQ home"
    >
      <span className="grid h-7 w-7 place-items-center rounded-[10px]" style={{ background: 'rgba(255,255,255,0.14)', color: '#b9f05a' }} aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 32 32" fill="none">
          <path d="M16 4c6 4 9 9 9 14a9 9 0 0 1-18 0c0-5 3-10 9-14Z" fill="currentColor" />
          <path d="M16 10v13M16 16l4-3.5M16 20l-4-3.5" stroke="#0f3b25" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
      <span className="font-heading text-[1.05rem] font-bold tracking-tight">
        Compost<span style={{ color: '#b9f05a' }}>IQ</span>
      </span>
    </Link>
  );
}

function LandingNav({ theme, toggleTheme }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState('');

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 12);
      let current = '';
      for (const l of NAV_LINKS) {
        const el = document.getElementById(l.id);
        if (el && el.getBoundingClientRect().top <= 150) current = l.id;
      }
      setActive(current);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (id) => { setOpen(false); scrollToId(id); };
  const reduce = useReducedMotion();

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-5 sm:pt-4">
      <div
        className="page-wrap rounded-[22px] px-2.5 py-2 transition-shadow duration-300 sm:px-3"
        style={{
          background: 'color-mix(in srgb, var(--surface) 86%, transparent)',
          backdropFilter: 'blur(20px) saturate(1.45)',
          WebkitBackdropFilter: 'blur(20px) saturate(1.45)',
          border: '1px solid color-mix(in srgb, var(--border) 80%, transparent)',
          boxShadow: scrolled ? 'var(--shadow)' : 'var(--shadow-sm)',
        }}
      >
        <div className="flex h-12 items-center justify-between gap-3">
          <NavBrand onClick={() => window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })} />

          <nav aria-label="Landing sections" className="hidden items-center gap-0.5 lg:flex">
            {NAV_LINKS.map((l) => {
              const isActive = active === l.id;
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => go(l.id)}
                  className="relative rounded-full px-3.5 py-2 text-[13px] font-semibold transition-colors duration-200"
                  style={{ color: isActive ? 'var(--brand)' : 'var(--text-2)' }}
                >
                  {isActive ? (
                    <motion.span
                      layoutId="landing-nav-active"
                      className="absolute inset-0 rounded-full"
                      style={{ background: 'var(--brand-soft)' }}
                      transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 460, damping: 36 }}
                      aria-hidden="true"
                    />
                  ) : null}
                  <span className="relative z-10">{l.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5">
            <button type="button" onClick={toggleTheme} className="btn btn-ghost btn-icon !h-9 !w-9" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}>
              {theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
            </button>
            <Link to="/login" className="hidden rounded-full px-3.5 py-2 text-[13px] font-semibold transition-colors hover:bg-black/[0.05] dark:hover:bg-white/[0.07] sm:inline-flex" style={{ color: 'var(--text)' }}>
              Sign in
            </Link>
            <Link
              to="/register"
              className="btn btn-dark btn-sm btn-sheen hidden !px-4 !py-2.5 sm:inline-flex"
            >
              Get started <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              className="btn btn-ghost btn-icon !h-9 !w-9 lg:hidden"
              aria-label={open ? 'Close menu' : 'Open menu'}
              aria-expanded={open}
              aria-controls="landing-mobile-menu"
            >
              {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {open ? (
          <motion.nav
            id="landing-mobile-menu"
            aria-label="Landing sections"
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="page-wrap mt-2 overflow-hidden rounded-[22px] p-2 lg:hidden"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: 'var(--shadow)' }}
          >
            {NAV_LINKS.map((l, i) => (
              <motion.button
                key={l.id}
                type="button"
                onClick={() => go(l.id)}
                className="nav-item w-full text-left"
                initial={reduce ? false : { opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.03 * i, duration: 0.22 }}
              >
                {l.label}
              </motion.button>
            ))}
            <div className="mt-2 grid grid-cols-2 gap-2 border-t p-1 pt-3" style={{ borderColor: 'var(--border)' }}>
              <Link to="/login" onClick={() => setOpen(false)} className="btn btn-secondary">Sign in</Link>
              <Link to="/register" onClick={() => setOpen(false)} className="btn btn-primary">Get started</Link>
            </div>
          </motion.nav>
        ) : null}
      </AnimatePresence>
    </header>
  );
}

/* --------------------------- Scroll reveal helper ------------------------ */
function ScrollProgressBar() {
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 260, damping: 32, restDelta: 0.001 });
  if (reduce) return null;
  return (
    <motion.div
      aria-hidden="true"
      className="fixed inset-x-0 top-0 z-[60] h-[3px] origin-left"
      style={{
        scaleX,
        background: 'linear-gradient(90deg, #2f9a5f 0%, #a9e53f 60%, #d8f9a0 100%)',
        boxShadow: '0 0 12px rgba(169, 229, 63, 0.55)',
      }}
    />
  );
}

function Reveal({ children, delay = 0, className = '', as = 'div' }) {
  const reduce = useReducedMotion();
  const M = motion[as] || motion.div;
  return (
    <M
      className={className}
      initial={reduce ? false : { opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.16 }}
      transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </M>
  );
}

function SectionHead({ eyebrow, title, intro, center = false, id }) {
  return (
    <div id={id} className={`scroll-mt-28 ${center ? 'mx-auto max-w-3xl text-center' : 'max-w-2xl'}`}>
      <span className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em]" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}>
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--accent)' }} aria-hidden="true" />
        {eyebrow}
      </span>
      <h2 className="mt-4 font-heading text-[1.75rem] font-semibold leading-[1.08] sm:text-4xl lg:text-[2.65rem]">{title}</h2>
      {intro ? <p className="mt-4 text-[15px] leading-relaxed sm:text-base" style={{ color: 'var(--text-2)' }}>{intro}</p> : null}
    </div>
  );
}

/* -------------------------------- Hero ----------------------------------- */
function HeroBin() {
  const reduce = useReducedMotion();
  const [frame, setFrame] = useState(0);
  const samples = useMemo(() => ([
    { temp: 51.4, moisture: 35.5, maturity: 33, stage: 'Active', label: 'Not yet mature' },
    { temp: 52.8, moisture: 37.1, maturity: 38, stage: 'Active', label: 'Not yet mature' },
    { temp: 54.0, moisture: 41.2, maturity: 44, stage: 'Active', label: 'Early maturity' },
    { temp: 55.6, moisture: 46.8, maturity: 52, stage: 'Active', label: 'Progressing' },
  ]), []);
  useEffect(() => {
    if (reduce) return undefined;
    const id = setInterval(() => setFrame((f) => (f + 1) % samples.length), 2600);
    return () => clearInterval(id);
  }, [reduce, samples.length]);
  const s = samples[frame];

  return (
    <div className="relative mx-auto w-full max-w-md">
      {/* Soft orbital decoration behind the card */}
      <div className="pointer-events-none absolute -inset-8 -z-0 opacity-70" aria-hidden="true">
        <div className="animate-spin-slow absolute inset-0 rounded-full border border-dashed" style={{ borderColor: 'rgba(169, 229, 63, 0.28)' }} />
        <div className="absolute inset-10 rounded-full" style={{ background: 'radial-gradient(circle, rgba(169,229,63,0.2), transparent 65%)' }} />
      </div>

      <motion.div
        className="relative overflow-hidden rounded-[30px] p-5 sm:p-6"
        style={{
          background: 'color-mix(in srgb, var(--surface) 94%, transparent)',
          backdropFilter: 'blur(18px)',
          WebkitBackdropFilter: 'blur(18px)',
          border: '1px solid rgba(255, 255, 255, 0.22)',
          boxShadow: '0 40px 80px -30px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(0,0,0,0.04)',
          color: 'var(--text)',
        }}
        initial={reduce ? false : { opacity: 0, y: 22, rotate: -1 }}
        animate={{ opacity: 1, y: 0, rotate: 0 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text)' }}>
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full rounded-full opacity-70" style={{ background: 'var(--accent)', animation: reduce ? undefined : 'ciqPulseRing 1.8s ease-out infinite' }} />
                <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: 'var(--brand)' }} />
              </span>
              Smart bin · GM-BIN-01
            </p>
            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>Green Meadows Residency · Wet waste bay A</p>
          </div>
          <div className="flex flex-wrap justify-end gap-1.5">
            <DemoBadge />
            <EstimateBadge />
          </div>
        </div>

        <div className="relative mt-5 grid grid-cols-[128px_1fr] items-center gap-4 sm:grid-cols-[144px_1fr] sm:gap-5">
          {/* Animated bin illustration */}
          <div className="relative mx-auto h-[190px] w-[118px] sm:h-[206px] sm:w-[132px]" aria-hidden="true">
            <div className="absolute left-1/2 top-0 h-4 w-[86%] -translate-x-1/2 rounded-t-xl" style={{ background: 'linear-gradient(180deg, #256746, #143826)' }} />
            <div className="absolute left-1/2 top-3 h-3 w-[30%] -translate-x-1/2 rounded-b-lg" style={{ background: '#0d1a13' }} />
            <div className="absolute inset-x-0 bottom-0 top-5 overflow-hidden rounded-[18px] border" style={{ background: 'linear-gradient(180deg, #2c6b45 0%, #1a452e 100%)', borderColor: 'rgba(255,255,255,0.14)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18)' }}>
              <motion.div
                className="absolute inset-x-0 bottom-0"
                style={{ background: 'linear-gradient(180deg, #b07f55 0%, #6f4a2c 100%)' }}
                initial={false}
                animate={{ height: `${42 + (frame * 7) % 26}%` }}
                transition={{ duration: reduce ? 0 : 1.2, ease: 'easeInOut' }}
              />
              <motion.div
                className="absolute inset-x-2 bottom-0 rounded-t-2xl"
                style={{ background: 'linear-gradient(180deg, #a4bd63 0%, #4c6b32 100%)', opacity: 0.82 }}
                initial={false}
                animate={{ height: `${18 + (frame * 5) % 16}%` }}
                transition={{ duration: reduce ? 0 : 1.4, ease: 'easeInOut' }}
              />
              {!reduce ? (
                <>
                  <motion.span className="absolute bottom-[58%] left-[22%] h-2 w-2 rounded-full" style={{ background: 'rgba(255,255,255,0.4)' }} animate={{ y: [0, -36, 0], opacity: [0, 0.9, 0] }} transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }} />
                  <motion.span className="absolute bottom-[46%] left-[56%] h-1.5 w-1.5 rounded-full" style={{ background: 'rgba(190, 245, 110, 0.75)' }} animate={{ y: [0, -30, 0], opacity: [0, 0.8, 0] }} transition={{ duration: 3.8, repeat: Infinity, delay: 0.9, ease: 'easeInOut' }} />
                  <motion.span className="absolute bottom-[50%] left-[72%] h-1.5 w-1.5 rounded-full" style={{ background: 'rgba(255,255,255,0.35)' }} animate={{ y: [0, -26, 0], opacity: [0, 0.7, 0] }} transition={{ duration: 4.1, repeat: Infinity, delay: 1.7, ease: 'easeInOut' }} />
                </>
              ) : null}
              <div className="absolute inset-x-0 top-3 flex justify-center">
                <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: 'rgba(8,20,13,0.5)', color: '#d8f9a0', border: '1px solid rgba(169,229,63,0.28)' }}>
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--accent)' }} /> SENSING
                </span>
              </div>
            </div>
            <div className="absolute -left-1 bottom-3 h-5 w-5 rounded-full border-2" style={{ borderColor: 'var(--accent)', background: '#173727' }} />
            <div className="absolute -right-1 bottom-3 h-5 w-5 rounded-full border-2" style={{ background: '#c79a6b', borderColor: '#f4e9dc' }} />
            <div className="absolute -bottom-1 left-1/2 h-2 w-[112%] -translate-x-1/2 rounded-full" style={{ background: 'rgba(0,0,0,0.22)', filter: 'blur(3px)' }} />
          </div>

          {/* Live-looking readings */}
          <div className="min-w-0 space-y-2.5">
            {[
              { icon: Thermometer, label: 'Temperature', value: s.temp.toFixed(1), unit: '°C', pct: (s.temp / 70) * 100, color: '#e07a3f', note: 'simulated reading' },
              { icon: Droplets, label: 'Moisture', value: s.moisture.toFixed(1), unit: '%', pct: s.moisture, color: '#2f8fd8', note: 'simulated reading' },
            ].map((m) => (
              <div key={m.label} className="rounded-2xl p-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--muted)' }}><m.icon size={13} style={{ color: m.color }} aria-hidden="true" /> {m.label}</span>
                  <span className="text-[10px]" style={{ color: 'var(--muted)' }}>{m.note}</span>
                </div>
                <p className="mt-1 font-heading text-2xl font-semibold tabular-nums">{m.value} <span className="text-sm font-medium" style={{ color: 'var(--muted)' }}>{m.unit}</span></p>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--surface-3, var(--border))' }}>
                  <motion.div className="h-full rounded-full" style={{ background: m.color }} animate={{ width: `${m.pct}%` }} transition={{ duration: reduce ? 0 : 0.9 }} />
                </div>
              </div>
            ))}
            <div className="rounded-2xl p-3" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--muted)' }}><Sparkles size={13} style={{ color: 'var(--brand)' }} aria-hidden="true" /> Maturity estimate</span>
                <EstimateBadge />
              </div>
              <p className="mt-1 font-heading text-2xl font-semibold tabular-nums">{s.maturity}<span className="text-sm font-medium" style={{ color: 'var(--muted)' }}>/100</span> <span className="ml-1 text-[11px] font-medium" style={{ color: 'var(--text-2)' }}>{s.label}</span></p>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--surface-3, var(--border))' }}>
                <motion.div className="h-full rounded-full" style={{ background: 'linear-gradient(90deg, var(--brand), var(--accent))' }} animate={{ width: `${s.maturity}%` }} transition={{ duration: reduce ? 0 : 0.9 }} />
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-1.5 rounded-2xl px-3 py-2.5 text-[11px] leading-relaxed" style={{ background: 'var(--surface-2)', color: 'var(--muted)' }}>
          <ShieldCheck size={13} className="mt-0.5 shrink-0" style={{ color: 'var(--brand)' }} aria-hidden="true" />
          Demo data: these are illustrative simulated values, not a real unit. Real dashboards show measured readings with timestamps and estimates with reasons.
        </div>
      </motion.div>

      <motion.div
        className="absolute -right-2 -top-5 hidden rounded-2xl px-3.5 py-2.5 text-[11px] font-semibold sm:flex sm:items-center sm:gap-2"
        style={{ background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', boxShadow: 'var(--shadow)' }}
        animate={reduce ? undefined : { y: [0, -8, 0] }}
        transition={{ duration: 4.6, repeat: Infinity, ease: 'easeInOut' }}
      >
        <span className="grid h-6 w-6 place-items-center rounded-lg" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}><QrCode size={14} aria-hidden="true" /></span>
        Passport on every bag
      </motion.div>
      <motion.div
        className="absolute -bottom-5 -left-4 hidden rounded-2xl px-3.5 py-2.5 text-[11px] font-semibold sm:flex sm:items-center sm:gap-2"
        style={{ background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', boxShadow: 'var(--shadow)' }}
        animate={reduce ? undefined : { y: [0, 7, 0] }}
        transition={{ duration: 5.2, repeat: Infinity, ease: 'easeInOut', delay: 0.6 }}
      >
        <span className="grid h-6 w-6 place-items-center rounded-lg" style={{ background: 'var(--accent-soft)', color: 'var(--accent-ink)' }}><Scale size={14} aria-hidden="true" /></span>
        Weighed &amp; recorded per household
      </motion.div>
    </div>
  );
}

/* ----------------------------- Passport preview -------------------------- */
function PreviewChart({ points, index }) {
  const W = 620;
  const H = 190;
  const pad = { l: 34, r: 14, t: 14, b: 24 };
  if (!points.length) return null;
  const temps = points.map((p) => p.temperature);
  const tMin = Math.floor(Math.min(...temps) - 4);
  const tMax = Math.ceil(Math.max(...temps) + 4);
  const x = (i) => pad.l + (i / Math.max(1, points.length - 1)) * (W - pad.l - pad.r);
  const yT = (v) => pad.t + (1 - (v - tMin) / Math.max(1, tMax - tMin)) * (H - pad.t - pad.b);
  const yM = (v) => pad.t + (1 - v / 100) * (H - pad.t - pad.b);
  const tPath = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${yT(p.temperature).toFixed(1)}`).join(' ');
  const mPath = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${yM(p.moisture).toFixed(1)}`).join(' ');
  const sel = points[Math.min(index, points.length - 1)];
  const activeX = x(Math.min(index, points.length - 1));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Temperature and moisture curve for the batch. Point ${index + 1} of ${points.length}: ${sel.temperature} degrees Celsius and ${sel.moisture} percent moisture.`}>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <line key={f} x1={pad.l} x2={W - pad.r} y1={pad.t + f * (H - pad.t - pad.b)} y2={pad.t + f * (H - pad.t - pad.b)} stroke="var(--border)" strokeDasharray="3 5" />
      ))}
      <text x={4} y={pad.t + 8} fontSize="9" fill="#e07a3f">{tMax}°C</text>
      <text x={4} y={H - pad.b + 2} fontSize="9" fill="#e07a3f">{tMin}°C</text>
      <text x={W - 26} y={pad.t + 8} fontSize="9" fill="#2f8fd8">100%</text>
      <text x={W - 20} y={H - pad.b + 2} fontSize="9" fill="#2f8fd8">0%</text>
      <path d={tPath} fill="none" stroke="#e07a3f" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
      <path d={mPath} fill="none" stroke="#2f8fd8" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
      <line x1={activeX} x2={activeX} y1={pad.t} y2={H - pad.b} stroke="var(--brand)" strokeWidth="1.4" strokeDasharray="4 3" />
      <circle cx={activeX} cy={yT(sel.temperature)} r="8" fill="#e07a3f" opacity="0.18" />
      <circle cx={activeX} cy={yM(sel.moisture)} r="8" fill="#2f8fd8" opacity="0.18" />
      <circle cx={activeX} cy={yT(sel.temperature)} r="5" fill="#e07a3f" stroke="var(--surface)" strokeWidth="2" />
      <circle cx={activeX} cy={yM(sel.moisture)} r="5" fill="#2f8fd8" stroke="var(--surface)" strokeWidth="2" />
      <text x={pad.l} y={H - 5} fontSize="9" fill="var(--muted)">{fmtDate(points[0].at)}</text>
      <text x={W - pad.r} y={H - 5} fontSize="9" fill="var(--muted)" textAnchor="end">{fmtDate(points[points.length - 1].at)}</text>
    </svg>
  );
}

function PassportPreviewSection() {
  const { data, loading, error, reload } = useAsync(async () => {
    const preview = await get('/public/shop-preview', { auth: false });
    const token = preview.listings?.find((l) => l.passportToken)?.passportToken;
    if (!token) return { demo: preview.demoData, passport: null };
    const pp = await get('/public/passport/' + encodeURIComponent(token), { auth: false });
    return { demo: preview.demoData, passport: pp.passport };
  }, []);
  const passport = data?.passport;
  const points = passport?.temperatureMoistureHistory || [];
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (points.length) setIndex(points.length - 1);
  }, [points.length]);

  const sel = points[Math.min(index, Math.max(0, points.length - 1))];
  const stageAt = useMemo(() => {
    if (!passport || !sel) return '';
    const t = new Date(sel.at || sel.timestamp).getTime();
    const hits = (passport.stageHistory || []).filter((h) => new Date(h.at).getTime() <= t + 12 * 3600 * 1000);
    return hits.length ? hits[hits.length - 1].stage : (passport.stageHistory?.[0]?.stage || passport.stage);
  }, [passport, sel]);
  const atEnd = points.length > 0 && index >= points.length - 1;

  return (
    <section className="px-3 py-6 sm:px-5 sm:py-8" aria-labelledby="passport-title">
      <div className="page-wrap">
        <SectionHead center eyebrow="Traceability" title={<span id="passport-title">Every bag carries its own compost passport.</span>} intro="Scan the QR on a bag to open a public, read-only record of the batch: stage, curing time, temperature and moisture history, inspection result, intended use and packed date. No household or personal data is on it." />
        <Reveal className="mt-10">
          <div className="card overflow-hidden" style={{ borderRadius: 32 }}>
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 sm:px-7" style={{ borderBottom: '1px solid var(--border)', background: 'var(--surface-2)' }}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge badge-brand"><QrCode size={12} aria-hidden="true" /> Passport preview</span>
                <DemoBadge />
                <Badge tone="outline">Public, read-only</Badge>
              </div>
              {passport ? <span className="text-xs" style={{ color: 'var(--muted)' }}>Batch {passport.batchId} · {passport.societyName}</span> : null}
            </div>

            {loading ? <div className="p-8"><Spinner label="Loading sample passport" /></div> : null}
            {error ? (
              <div className="p-6 text-center text-sm">
                <p style={{ color: 'var(--danger)' }}>{errorMessage(error)}</p>
                <Button variant="secondary" size="sm" className="mt-3" onClick={reload}>Try again</Button>
              </div>
            ) : null}
            {!loading && !error && !passport ? (
              <div className="p-8 text-center text-sm" style={{ color: 'var(--muted)' }}>
                {data?.demo === false ? 'Demo mode is off, so sample passport data is not shown here. Sign in to browse live listings.' : 'No sample passport is available yet. Seed the demo data to preview one.'}
              </div>
            ) : null}
            {passport && points.length ? (
              <div className="grid gap-0 lg:grid-cols-[1.55fr_1fr]">
                <div className="p-5 sm:p-7">
                  <PreviewChart points={points} index={index} />
                  <div className="mt-5">
                    <label htmlFor="pp-slider" className="label">Drag through the batch’s life ({points.length} recorded readings)</label>
                    <input
                      id="pp-slider"
                      type="range"
                      min="0"
                      max={points.length - 1}
                      step="1"
                      value={Math.min(index, points.length - 1)}
                      onChange={(e) => setIndex(Number(e.target.value))}
                      className="w-full"
                      aria-valuetext={`${fmtDate(sel?.at || sel?.timestamp)}: ${sel?.temperature} degrees Celsius, ${sel?.moisture} percent moisture, stage ${stageAt}`}
                    />
                    <div className="mt-1 flex items-center justify-between text-[11px]" style={{ color: 'var(--muted)' }}>
                      <span>{fmtDate(points[0].at)} · batch started</span>
                      <span>{fmtDate(points[points.length - 1].at)} · latest reading</span>
                    </div>
                  </div>
                  <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {[
                      { label: 'Date', value: fmtDate(sel.at || sel.timestamp), icon: Clock, color: 'var(--brand)' },
                      { label: 'Stage then', value: stageAt, icon: TrendingUp, color: 'var(--brand)' },
                      { label: 'Temperature', value: `${sel.temperature} °C`, icon: Thermometer, color: '#e07a3f' },
                      { label: 'Moisture', value: `${sel.moisture}%`, icon: Droplets, color: '#2f8fd8' },
                    ].map((c) => (
                      <div key={c.label} className="rounded-2xl p-3.5" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                        <p className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--muted)' }}><c.icon size={12} style={{ color: c.color }} aria-hidden="true" /> {c.label}</p>
                        <p className="mt-1 text-sm font-semibold">{c.value}</p>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="space-y-5 p-5 sm:p-7" style={{ borderTop: '1px solid var(--border)', background: 'var(--surface-2)' }}>
                  <div>
                    <p className="eyebrow">Inspection result</p>
                    <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm font-semibold">
                      <FileCheck2 size={15} style={{ color: 'var(--ok)' }} aria-hidden="true" />
                      {passport.inspectionResult === 'approved' ? 'Approved by the Processing Operator' : passport.inspectionResult === 'rejected' ? 'Rejected — not released' : 'Pending inspection'}
                      {!atEnd ? <Badge tone="outline">Recorded at harvest</Badge> : null}
                    </p>
                    {passport.operatorApproval?.approvedOn ? <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>Approved on {fmtDate(passport.operatorApproval.approvedOn)}</p> : null}
                  </div>
                  <div>
                    <p className="eyebrow">Intended use (generated from batch records)</p>
                    <p className="mt-1.5 text-sm font-semibold">{passport.intendedUse}</p>
                    <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--muted)' }}>Only from stage, curing days, peak temperature, final moisture and inspection result. No nutrient, organic or edible-crop claim.</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-2xl p-4" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                      <p className="text-[11px]" style={{ color: 'var(--muted)' }}>Curing days</p>
                      <p className="mt-1 font-heading text-2xl font-semibold">{passport.curingDays}</p>
                    </div>
                    <div className="rounded-2xl p-4" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                      <p className="text-[11px]" style={{ color: 'var(--muted)' }}>Peak temperature</p>
                      <p className="mt-1 font-heading text-2xl font-semibold">{passport.peakTemperature} °C</p>
                    </div>
                  </div>
                  <p className="flex items-start gap-1.5 text-[11px] leading-relaxed" style={{ color: 'var(--muted)' }}>
                    <Lock size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                    The full passport is public and read-only. It is unguessable, scoped to one batch or bag, and contains no resident names, phone numbers or household IDs.
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ----------------------------- Shop preview ------------------------------ */
function ShopPreviewSection() {
  const { data, loading, error, reload } = useAsync(() => get('/public/shop-preview', { auth: false }), []);
  const listings = data?.listings || [];
  return (
    <section id="shop" className="scroll-mt-28 px-3 py-6 sm:px-5 sm:py-8" aria-labelledby="shop-title">
      <div className="page-wrap">
        <div className="rounded-[32px] p-5 sm:p-10 lg:p-14" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <SectionHead eyebrow="Built-in shop" title={<span id="shop-title">Cured compost, sold or shared back — only from approved batches.</span>} intro="Society stores and verified resident sellers list compost from harvested batches that passed operator inspection. Buyers and residents can buy; nobody can buy their own listing." />
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <DemoBadge />
              <Link to="/login" className="btn btn-primary">Sign in to shop <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
          </div>

          {loading ? <div className="mt-8"><Spinner label="Loading sample listings" /></div> : null}
          {error ? (
            <div className="card card-pad mt-8 text-center text-sm">
              <p style={{ color: 'var(--danger)' }}>{errorMessage(error)}</p>
              <Button variant="secondary" size="sm" className="mt-3" onClick={reload}>Try again</Button>
            </div>
          ) : null}
          {!loading && !error && !listings.length ? (
            <div className="card card-pad mt-8 text-center text-sm" style={{ color: 'var(--muted)' }}>
              {data?.demoData === false ? 'Demo mode is off. Sign in and browse the live shop to see current listings.' : 'No sample listings yet. Seed the demo data to preview the shop.'}
            </div>
          ) : null}
          {listings.length ? (
            <div className="mt-9 grid gap-5 md:grid-cols-3">
              {listings.map((l, i) => (
                <Reveal key={l.id} delay={i * 0.08}>
                  <article className="card card-hover flex h-full flex-col overflow-hidden" style={{ borderRadius: 26 }}>
                    <div className="relative h-40" style={{ background: 'linear-gradient(135deg, var(--compost-soft), var(--brand-soft) 65%, var(--accent-soft))' }}>
                      <div className="grid-bg absolute inset-0 opacity-60" aria-hidden="true" />
                      {l.photo ? <img src={l.photo} alt="" className="relative h-full w-full object-cover" loading="lazy" /> : (
                        <span className="relative grid h-full w-full place-items-center" aria-hidden="true">
                          <span className="grid h-20 w-20 place-items-center rounded-full" style={{ background: 'color-mix(in srgb, var(--surface) 70%, transparent)', color: 'var(--compost)' }}>
                            <Leaf size={36} />
                          </span>
                        </span>
                      )}
                      <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
                        <Badge tone="brand">{l.maturityLabel}</Badge>
                        <DemoBadge />
                      </div>
                    </div>
                    <div className="flex flex-1 flex-col p-5">
                      <h3 className="font-heading text-base font-semibold leading-snug">{l.title}</h3>
                      <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>{l.sellerName} · {l.society?.name}</p>
                      <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--text-2)' }}>{l.qualitySummary}</p>
                      <div className="mt-4 flex items-end justify-between gap-2">
                        <p className="font-heading text-2xl font-semibold leading-none">{money(l.pricePerKg)}<span className="text-xs font-medium" style={{ color: 'var(--muted)' }}>/kg</span></p>
                        <Badge tone="lime">{l.qualityScore}/100 quality</Badge>
                      </div>
                      <p className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>{kg(l.availableKg)} available · batch {l.batchId}</p>
                      <div className="mt-4 flex items-center justify-between gap-2 border-t pt-3.5 text-xs" style={{ borderColor: 'var(--border)' }}>
                        {l.sellerRating?.count > 0 ? <Stars value={l.sellerRating.avg} count={l.sellerRating.count} size={12} /> : <span style={{ color: 'var(--muted)' }}>No reviews yet</span>}
                        <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--brand)' }}><ShieldCheck size={13} aria-hidden="true" /> Passport attached</span>
                      </div>
                    </div>
                  </article>
                </Reveal>
              ))}
            </div>
          ) : null}
          <p className="mt-6 text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
            Sample listings are seeded Demo data. Live prices, stock and totals are calculated on the server. Payment is cash on delivery; no real money is taken.
          </p>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------ Impact section --------------------------- */
function ImpactSection() {
  const { data, loading, error, reload } = useAsync(() => get('/public/impact', { auth: false }), []);
  return (
    <section className="px-3 py-6 sm:px-5 sm:py-8" aria-labelledby="impact-title">
      <div className="page-wrap">
        <div className="rounded-[32px] p-5 sm:p-10 lg:p-14" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
          <SectionHead eyebrow="Impact" title={<span id="impact-title">What the platform reports — and what it refuses to invent.</span>} intro="Impact numbers are shown only when they come from a real, physical unit. Demo and simulated telemetry is never presented as real impact. Environmental figures such as avoided CO₂e are always model-based estimates." />
          <Reveal className="mt-9">
            <div className="card card-pad sm:p-7" style={{ borderRadius: 26 }}>
              {loading ? <Spinner label="Checking for real unit data" /> : null}
              {error ? (
                <div className="text-center text-sm">
                  <p style={{ color: 'var(--danger)' }}>{errorMessage(error)}</p>
                  <Button variant="secondary" size="sm" className="mt-3" onClick={reload}>Try again</Button>
                </div>
              ) : null}
              {data && !data.hasRealUnitData ? (
                <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr] lg:items-center">
                  <div>
                    <span className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold" style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}>
                      <ShieldCheck size={14} aria-hidden="true" /> Honest by default
                    </span>
                    <h3 className="mt-4 font-heading text-2xl font-semibold">No real unit data yet</h3>
                    <p className="mt-2.5 text-sm leading-relaxed" style={{ color: 'var(--text-2)' }}>
                      {data.message || 'Impact numbers will appear only after a physical bin sends sensor readings.'} The demo society runs on simulated telemetry, so its totals stay inside the signed-in dashboards and are labelled Demo data there.
                    </p>
                  </div>
                  <ul className="grid gap-2.5 sm:grid-cols-2">
                    {(data.fields || []).map((f) => (
                      <li key={f} className="flex items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                        <span className="font-semibold">{f}</span>
                        <span className="badge badge-outline">Awaiting real unit</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {data?.hasRealUnitData ? (
                <div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    {[
                      { label: 'Waste processed', value: kg(data.processedKg, 1) },
                      { label: 'Compost produced', value: kg(data.producedKg, 1) },
                      { label: 'Compost reused', value: kg(data.reusedKg, 1) },
                      { label: 'Compost sold', value: kg(data.soldKg, 1) },
                    ].map((s) => (
                      <div key={s.label} className="rounded-2xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                        <p className="stat-label">{s.label}</p>
                        <p className="stat-value mt-2">{s.value}</p>
                      </div>
                    ))}
                    <div className="rounded-2xl p-4" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                      <p className="flex flex-wrap items-center gap-1.5 stat-label">Estimated CO₂e avoided <EstimateBadge /></p>
                      <p className="stat-value mt-2">{kg(data.co2Avoided?.kg, 1)}</p>
                      <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--muted)' }}>{(data.co2Avoided?.reasons || [])[0] || `Model factor ${data.co2Avoided?.factor} kg CO₂e per kg of recorded wet waste.`}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>Based only on batches with hardware sensor readings.</p>
                </div>
              ) : null}
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------ FAQ accordion ---------------------------- */
const FAQS = [
  {
    q: 'How are the bin’s actuators kept safe?',
    a: 'Stir and spray commands are checked against interlocks on the server and on the ESP32. Stirring is limited to a short motor run and a daily count; spraying is blocked when moisture is not below the dry threshold, and is capped per run and per day. A physical emergency stop blocks every command until the unit operator inspects the unit and resets it. A motor timeout, lid/limit switch and pump flow limit protect the hardware.',
  },
  {
    q: 'How is compost quality shown without making claims?',
    a: 'Quality comes only from recorded batch data: lifecycle stage, curing days, peak temperature, final moisture, contamination flags and the operator’s inspection checklist. An “Estimate” label and the reasons behind it appear on every predicted value such as maturity, output and suggested price. Intended use is generated from the same records, for example “Suitable for garden beds and potted plants”. CompostIQ makes no nutrient, organic or edible-crop claim, and sellers cannot edit the intended-use label.',
  },
  {
    q: 'What can residents sell?',
    a: 'Residents can list surplus compost from their own share-back allocation on the built-in shop. A listing goes live only after the Society Administrator approves it, and the batch’s compost passport is attached automatically. Residents cannot edit the intended-use label or list compost from unapproved, uncured batches. The share-back percentage is set by the Society Administrator; until it is set, share-back stays off.',
  },
  {
    q: 'What about privacy and data deletion?',
    a: 'Personal data is kept minimal. Deposits and passports use a pseudonymous household code such as HH-001 rather than a resident’s name, and public passports contain no personal data at all. A resident can open Privacy in the top bar to see exactly what is stored and request deletion: personal fields such as name, phone and email are anonymised and the login is disabled, while non-identifying weight totals are kept under the household code for batch traceability.',
  },
];

function FaqSection() {
  const [open, setOpen] = useState(0);
  return (
    <section id="faq" className="scroll-mt-28 px-3 py-10 sm:px-5 sm:py-14" aria-labelledby="faq-title">
      <div className="page-wrap grid gap-9 lg:grid-cols-[0.85fr_1.4fr] lg:gap-14">
        <div>
          <SectionHead eyebrow="FAQ" title={<span id="faq-title">Questions people ask before they trust a bin.</span>} intro="Short, direct answers about safety, quality, selling and privacy." />
        </div>
        <div className="space-y-3">
          {FAQS.map((f, i) => {
            const isOpen = open === i;
            return (
              <Reveal key={f.q} delay={i * 0.05}>
                <div
                  className="card overflow-hidden transition-colors duration-200"
                  style={{ borderRadius: 22, borderColor: isOpen ? 'var(--brand)' : 'var(--border)', background: 'var(--surface)' }}
                >
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? -1 : i)}
                    aria-expanded={isOpen}
                    aria-controls={`faq-panel-${i}`}
                    className="flex w-full items-center justify-between gap-3 px-5 py-4.5 text-left text-sm font-semibold sm:px-6"
                    style={{ paddingTop: 18, paddingBottom: 18 }}
                  >
                    <span className="flex items-start gap-3">
                      <span className="mt-0.5 font-heading text-xs font-bold" style={{ color: 'var(--brand)' }}>0{i + 1}</span>
                      <span>{f.q}</span>
                    </span>
                    <motion.span
                      animate={{ rotate: isOpen ? 180 : 0 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full"
                      style={{ background: isOpen ? 'var(--brand)' : 'var(--surface-2)', color: isOpen ? 'var(--brand-contrast)' : 'var(--muted)' }}
                      aria-hidden="true"
                    >
                      <ChevronDown size={16} />
                    </motion.span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen ? (
                      <motion.div
                        id={`faq-panel-${i}`}
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                        className="overflow-hidden"
                      >
                        <p className="px-5 pb-5 text-sm leading-relaxed sm:px-6 sm:pl-[3.1rem]" style={{ color: 'var(--text-2)' }}>{f.a}</p>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* -------------------------------- Landing -------------------------------- */
export function LandingPage() {
  const { theme, toggleTheme, publicConfig } = useApp();
  useDocumentTitle('');
  const reduce = useReducedMotion();

  const steps = [
    { icon: Scale, title: 'Deposit', text: 'A resident starts a deposit on their phone. The server opens a short-lived session for that bin; no lid reader is needed.' },
    { icon: GaugeIcon, title: 'Weigh and record', text: 'The resident opens the lid by hand. Once it closes and the load cell settles, the bin sends the weight difference and it is linked to the household and current batch.' },
    { icon: SlidersHorizontal, title: 'Monitor and stir', text: 'Temperature, moisture and weight stream in. The dashboard shows device status, alerts, stirring countdown and one recommended next action with its data.' },
    { icon: FileCheck2, title: 'Inspect and approve', text: 'At Ready for Harvest the operator works through a checklist and approves or rejects. Harvest records a measured final weight, separate from the maturity and output estimates.' },
    { icon: Package, title: 'Pack and sell or reuse', text: 'Bags are recorded, added to inventory and given a QR passport. Approved compost is listed in the shop or logged as internal reuse for society gardens and residents.' },
  ];

  const features = [
    { icon: Cpu, title: 'Smart bin sensing', text: 'Temperature, capacitive moisture and load-cell weight with timestamps, source and stale/online/fault status.' },
    { icon: ShieldCheck, title: 'Safe stirring', text: 'Short motor runs, a daily stir limit, motor timeout and a stirring-due alert — all blocked during emergency stop.' },
    { icon: Droplets, title: 'Moisture loop', text: 'A limited pump corrects dryness only below the low-moisture threshold, with before/after readings and an improved-or-not verdict.' },
    { icon: ScanLine, title: 'Traceability', text: 'Every batch runs from first deposit to sale with a stage history, event log, contributing households and inspection record.' },
    { icon: QrCode, title: 'Passport QR', text: 'One public, read-only passport per bag with an unguessable token and no household or personal data.' },
    { icon: ShoppingBag, title: 'Built-in shop', text: 'Store and resident listings from approved batches, cart, split orders, cash-on-delivery status, wishlist and reviews.' },
    { icon: BarChart3, title: 'Role dashboards', text: 'Five focused dashboards — resident, operator, society administrator, buyer and platform administrator — each with only its own tabs.' },
  ];

  const roles = [
    { icon: Users, title: 'Resident', text: 'Track total kg and monthly deposits, see segregation tips, follow share-back allocation, start a deposit, and buy or list compost.', tone: 'var(--brand)', soft: 'var(--brand-soft)' },
    { icon: SlidersHorizontal, title: 'Processing Operator', text: 'Watch temperature, moisture and weight; act on alerts and recommendations; stir, spray and log dry material; inspect, harvest and pack.', tone: 'var(--compost)', soft: 'var(--compost-soft)' },
    { icon: Store, title: 'Society Administrator', text: 'See units, inventory, orders and impact; add residents; set share-back; publish store listings, log reuse and approve resident listings.', tone: 'var(--brand)', soft: 'var(--brand-soft)' },
    { icon: Truck, title: 'Buyer', text: 'Browse cured compost with quality and passport details, manage a cart and delivery addresses, track orders, reorder and review.', tone: 'var(--info)', soft: 'var(--info-soft)' },
    { icon: ShieldCheck, title: 'Platform Administrator', text: 'Manage societies, register ESP32 units and rotate device keys, moderate listings, orders and reviews, and configure thresholds with an audit trail.', tone: 'var(--warn)', soft: 'var(--warn-soft)' },
  ];

  return (
    <div className="min-h-screen overflow-x-hidden" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-full focus:px-4 focus:py-2 focus:text-sm focus:font-semibold" style={{ background: 'var(--brand)', color: 'var(--brand-contrast)' }}>Skip to main content</a>
      <ScrollProgressBar />
      <LandingNav theme={theme} toggleTheme={toggleTheme} />

      <main id="main">
        {/* Hero */}
        <section className="relative px-3 pt-3 sm:px-5 sm:pt-4" aria-labelledby="hero-title">
          <div className="hero-shell relative overflow-hidden rounded-[30px] sm:rounded-[42px]">
            {/* Full-bleed background video */}
            <video
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              src="/hero-bg.mp4"
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              aria-hidden="true"
            />
            {/* Professional dark-emerald scrim for crisp text contrast */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(135deg, rgba(7, 22, 14, 0.86) 0%, rgba(11, 34, 21, 0.72) 52%, rgba(7, 20, 13, 0.9) 100%)',
              }}
              aria-hidden="true"
            />
            <div className="grid-bg-dark hero-rings pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" />
            <motion.div
              className="pointer-events-none absolute -left-24 top-1/3 h-80 w-80 rounded-full opacity-30 blur-3xl"
              style={{ background: '#2f9a5f' }}
              animate={reduce ? undefined : { y: [0, -24, 0], x: [0, 14, 0], scale: [1, 1.08, 1] }}
              transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
              aria-hidden="true"
            />
            <motion.div
              className="pointer-events-none absolute -right-20 -top-24 h-96 w-96 rounded-full opacity-25 blur-3xl"
              style={{ background: '#a9e53f' }}
              animate={reduce ? undefined : { y: [0, 22, 0], x: [0, -16, 0], scale: [1, 1.06, 1] }}
              transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut', delay: 1 }}
              aria-hidden="true"
            />

            <div className="page-wrap relative grid items-center gap-12 pb-20 pt-28 sm:pt-32 lg:grid-cols-[1.06fr_0.94fr] lg:gap-10 lg:pb-28 lg:pt-40">
              <div className="max-w-2xl">
                <motion.div
                  className="flex flex-wrap items-center gap-2"
                  initial={reduce ? false : { opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                >
                  <span className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[11px] font-semibold tracking-wide" style={{ background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.16)', color: 'var(--on-ink-soft)', backdropFilter: 'blur(8px)' }}>
                    <Recycle size={13} style={{ color: 'var(--accent)' }} aria-hidden="true" /> Smart-bin composting for housing societies
                  </span>
                  {publicConfig.demoMode ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold" style={{ background: 'rgba(169,229,63,0.16)', color: '#d8f9a0', border: '1px solid rgba(169,229,63,0.32)', backdropFilter: 'blur(8px)' }}>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'var(--accent)' }} /> Demo mode
                    </span>
                  ) : null}
                </motion.div>

                <motion.h1
                  id="hero-title"
                  className="mt-6 font-heading text-[2.15rem] font-semibold leading-[1.04] tracking-[-0.03em] text-white sm:text-[3.2rem] lg:text-[3.7rem] xl:text-[4.15rem]"
                  initial={reduce ? false : { opacity: 0, y: 26 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                >
                  Turn everyday wet waste into <span className="text-gradient-lime">traced, trusted compost</span> — right inside your society.
                </motion.h1>

                <motion.p
                  className="mt-6 max-w-xl text-base leading-relaxed sm:text-lg"
                  style={{ color: 'var(--on-ink-soft)' }}
                  initial={reduce ? false : { opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
                >
                  CompostIQ weighs and records every deposit, watches the bin’s temperature and moisture, guides the operator’s next action, and carries each batch through inspection, harvest, a QR passport and a built-in shop.
                </motion.p>

                <motion.p
                  className="mt-3 max-w-xl text-xs leading-relaxed"
                  style={{ color: 'var(--on-ink-muted)' }}
                  initial={reduce ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.6, delay: 0.16 }}
                >
                  Pilot scope: one smart bin in one society. Where noted, readings and deposits are simulated Demo data; hardware readings are labelled Live hardware in the dashboards.
                </motion.p>

                <motion.div
                  className="mt-8 flex flex-wrap items-center gap-3"
                  initial={reduce ? false : { opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.55, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
                >
                  <Link to="/register" className="btn btn-lime btn-lg btn-sheen">Get started <ArrowRight size={18} aria-hidden="true" /></Link>
                  <button type="button" onClick={() => scrollToId('how-it-works')} className="btn btn-on-dark btn-lg">
                    See how it works <ArrowDown size={17} aria-hidden="true" />
                  </button>
                </motion.div>

                <motion.ul
                  className="mt-8 grid gap-x-6 gap-y-2.5 text-[13px] sm:grid-cols-2"
                  style={{ color: 'var(--on-ink-soft)' }}
                  initial={reduce ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.6, delay: 0.32 }}
                >
                  {['No lid reader needed', 'Operator-approved before sale', 'Every estimate shows its reason', 'Role-based access on the server'].map((t) => (
                    <li key={t} className="inline-flex items-center gap-2"><CheckCircle2 size={15} style={{ color: 'var(--accent)' }} aria-hidden="true" /> {t}</li>
                  ))}
                </motion.ul>
              </div>

              <HeroBin />
            </div>

            <div className="pointer-events-none absolute inset-x-0 bottom-5 hidden justify-center lg:flex" aria-hidden="true">
              <motion.button
                type="button"
                tabIndex={-1}
                onClick={() => scrollToId('how-it-works')}
                className="pointer-events-auto inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em]"
                style={{ color: 'var(--on-ink-muted)', border: '1px solid rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)' }}
                animate={reduce ? undefined : { y: [0, 4, 0] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
              >
                Scroll to explore <ChevronDown size={13} />
              </motion.button>
            </div>
          </div>
        </section>

        {/* Problem */}
        <section className="px-3 py-12 sm:px-5 sm:py-20" aria-labelledby="problem-title">
          <div className="page-wrap grid gap-10 lg:grid-cols-[1fr_1.05fr] lg:items-center lg:gap-14">
            <Reveal>
              <SectionHead eyebrow="The problem" title={<span id="problem-title">Wet waste is heavy, messy and mostly sent away — and compost quality is hard to trust.</span>} />
              <div className="prose-landing mt-5 space-y-3.5 text-sm leading-relaxed sm:text-base">
                <p>When kitchen and garden wet waste leaves a society as mixed garbage, it adds weight and moisture to transport and is rarely recovered as a useful product. Composting on site keeps that material close to where it was generated, so the society can turn it into something its own gardens and neighbours can use.</p>
                <p>But a bin that simply sits and rots is not enough. Compost needs air and the right moisture, and it needs to be turned on a schedule. A batch harvested too early, too wet, or contaminated with plastic or glass is not something anyone should buy or spread.</p>
                <p>That is why quality is usually not trusted: buyers cannot see how a batch was handled, residents cannot see what happened to their deposits, and operators have no record to stand behind. CompostIQ answers each of those with recorded data, explainable estimates and a public passport — not marketing claims.</p>
              </div>
            </Reveal>
            <Reveal delay={0.08}>
              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  { icon: Trash2, title: 'Wet waste leaves as mixed garbage', text: 'Heavy, wet material is trucked away instead of being recovered on site.', bg: 'var(--danger-soft)', fg: 'var(--danger)' },
                  { icon: Leaf, title: 'On-site composting needs attention', text: 'Aeration, moisture and time decide whether a batch becomes usable compost.', bg: 'var(--brand-soft)', fg: 'var(--brand)' },
                  { icon: Droplets, title: 'Too wet or too dry stalls the process', text: 'Dry piles stop breaking down; soggy piles turn anaerobic and smell.', bg: 'var(--info-soft)', fg: 'var(--info)' },
                  { icon: ShieldCheck, title: 'Quality without records is a guess', text: 'Buyers and residents cannot verify curing time, temperature or contamination.', bg: 'var(--compost-soft)', fg: 'var(--compost)' },
                ].map((c, i) => (
                  <article key={c.title} className="card card-hover p-5 sm:p-6" style={{ borderRadius: 26, animationDelay: `${i * 60}ms` }}>
                    <span className="grid h-12 w-12 place-items-center rounded-2xl" style={{ background: c.bg, color: c.fg }}><c.icon size={21} aria-hidden="true" /></span>
                    <h3 className="mt-4 font-heading text-[15px] font-semibold leading-snug">{c.title}</h3>
                    <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>{c.text}</p>
                  </article>
                ))}
              </div>
            </Reveal>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-28 px-3 py-4 sm:px-5 sm:py-8" aria-labelledby="how-title">
          <div className="page-wrap">
            <div className="rounded-[32px] p-5 py-10 sm:p-10 sm:py-14 lg:p-16" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
              <SectionHead center eyebrow="How it works" title={<span id="how-title">Five steps from the kitchen bucket to a bag with a passport.</span>} intro="Each step records something real: a weight, a reading, an inspection decision or a packed bag." />
              <ol className="relative mx-auto mt-12 max-w-3xl">
                <span className="absolute left-[23px] top-4 hidden h-[calc(100%-4rem)] w-0.5 sm:block" style={{ background: 'linear-gradient(180deg, var(--brand), var(--accent), var(--border-strong))' }} aria-hidden="true" />
                {steps.map((s, i) => (
                  <li key={s.title} className="relative pb-5 last:pb-0">
                    <Reveal delay={0.05 * i} className="sm:pl-16">
                      <span className="absolute left-0 top-4 hidden h-12 w-12 place-items-center rounded-full font-heading text-sm font-bold sm:grid" style={{ background: 'linear-gradient(135deg, var(--brand), var(--brand-strong))', color: 'var(--brand-contrast)', boxShadow: '0 0 0 5px var(--surface-2), 0 14px 24px -12px var(--brand)' }} aria-hidden="true">{i + 1}</span>
                      <div className="card card-hover flex gap-4 p-5 sm:p-6" style={{ borderRadius: 26 }}>
                        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}><s.icon size={21} aria-hidden="true" /></span>
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 font-heading text-base font-semibold sm:text-lg">
                            <span className="badge badge-brand sm:hidden">Step {i + 1}</span>
                            {s.title}
                          </p>
                          <p className="mt-1.5 text-sm leading-relaxed" style={{ color: 'var(--text-2)' }}>{s.text}</p>
                        </div>
                      </div>
                    </Reveal>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-28 px-3 py-12 sm:px-5 sm:py-20" aria-labelledby="features-title">
          <div className="page-wrap">
            <SectionHead center eyebrow="Features" title={<span id="features-title">Everything a society needs to compost and sell with confidence.</span>} intro="Built around recorded data, safe actuators and clear separation between what is measured and what is estimated." />
            <div className="mt-11 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((f, i) => (
                <Reveal key={f.title} delay={(i % 3) * 0.06} className="h-full">
                  <article className="card card-hover group h-full p-6" style={{ borderRadius: 26 }}>
                    <span className="grid h-12 w-12 place-items-center rounded-2xl transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }}><f.icon size={22} aria-hidden="true" /></span>
                    <h3 className="mt-5 font-heading text-[17px] font-semibold">{f.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-2)' }}>{f.text}</p>
                  </article>
                </Reveal>
              ))}
              <Reveal delay={0.06} className="h-full">
                <article className="panel-dark relative h-full overflow-hidden rounded-[26px] p-6">
                  <div className="grid-bg-dark absolute inset-0 opacity-60" aria-hidden="true" />
                  <div className="relative">
                    <span className="grid h-12 w-12 place-items-center rounded-2xl" style={{ background: 'rgba(169,229,63,0.16)', color: 'var(--accent)' }}><Sparkles size={22} aria-hidden="true" /></span>
                    <h3 className="mt-5 font-heading text-[17px] font-semibold text-white">Estimates you can inspect</h3>
                    <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--on-ink-soft)' }}>
                      Maturity, output, share-back, suggested price and CO₂e avoided are clearly badged as estimates, each with its reasons and the readings or records behind it. Measured values never hide behind an estimate.
                    </p>
                  </div>
                </article>
              </Reveal>
            </div>
          </div>
        </section>

        {/* Passport preview */}
        <PassportPreviewSection />

        {/* Shop preview */}
        <ShopPreviewSection />

        {/* Who it is for */}
        <section id="roles" className="scroll-mt-28 px-3 py-12 sm:px-5 sm:py-20" aria-labelledby="roles-title">
          <div className="page-wrap">
            <SectionHead center eyebrow="Who it is for" title={<span id="roles-title">Five roles, five focused dashboards.</span>} intro="Each role sees only its own tabs. Notifications, cart, account and privacy sit in the top bar; sub-views are switches inside a page." />
            <div className="mt-11 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {roles.map((r, i) => (
                <Reveal key={r.title} delay={(i % 3) * 0.06} className="h-full">
                  <article className="card card-hover group h-full p-6" style={{ borderRadius: 26 }}>
                    <div className="flex items-center gap-3.5">
                      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl transition-transform duration-300 group-hover:scale-110" style={{ background: r.soft, color: r.tone }}><r.icon size={22} aria-hidden="true" /></span>
                      <h3 className="font-heading text-[17px] font-semibold">{r.title}</h3>
                    </div>
                    <p className="mt-3.5 text-sm leading-relaxed" style={{ color: 'var(--text-2)' }}>{r.text}</p>
                  </article>
                </Reveal>
              ))}
              <Reveal delay={0.12} className="h-full">
                <article className="flex h-full flex-col justify-between gap-5 rounded-[26px] p-6" style={{ background: 'linear-gradient(145deg, var(--brand-soft), var(--accent-soft))', border: '1px solid color-mix(in srgb, var(--brand) 22%, transparent)' }}>
                  <div>
                    <span className="badge badge-brand">Demo accounts</span>
                    <h3 className="mt-3 font-heading text-[17px] font-semibold">Try a role in demo mode</h3>
                    <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-2)' }}>When DEMO_MODE is on, the sign-in page offers one-click demo accounts for all five roles. Demo accounts are never available when it is off.</p>
                  </div>
                  <Link to="/login" className="btn btn-primary w-fit">Open sign in <ArrowRight size={15} aria-hidden="true" /></Link>
                </article>
              </Reveal>
            </div>
          </div>
        </section>

        {/* Impact */}
        <ImpactSection />

        {/* FAQ */}
        <FaqSection />

        {/* Final call to action */}
        <section className="px-3 pb-10 pt-4 sm:px-5 sm:pb-14" aria-labelledby="cta-title">
          <div className="page-wrap">
            <Reveal>
              <div className="hero-shell relative overflow-hidden rounded-[32px] px-6 py-14 text-center sm:rounded-[40px] sm:px-12 sm:py-20">
                <div className="grid-bg-dark absolute inset-0 opacity-60" aria-hidden="true" />
                <div className="pointer-events-none absolute -left-16 -top-20 h-72 w-72 rounded-full opacity-25 blur-3xl" style={{ background: '#a9e53f' }} aria-hidden="true" />
                <div className="pointer-events-none absolute -bottom-24 -right-10 h-80 w-80 rounded-full opacity-30 blur-3xl" style={{ background: '#2f9a5f' }} aria-hidden="true" />
                <div className="relative mx-auto max-w-2xl">
                  <span className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[11px] font-semibold" style={{ background: 'rgba(169,229,63,0.16)', color: '#d8f9a0', border: '1px solid rgba(169,229,63,0.3)' }}>
                    <Leaf size={13} aria-hidden="true" /> Start with your society
                  </span>
                  <h2 id="cta-title" className="mt-5 font-heading text-3xl font-semibold leading-[1.08] text-white sm:text-[2.6rem] lg:text-5xl">Give every deposit a record — and every bag a story it can prove.</h2>
                  <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed sm:text-base" style={{ color: 'var(--on-ink-soft)' }}>
                    Create a Resident or Buyer account, or ask your society office for the join code. Operators and administrators are set up by the society or platform team.
                  </p>
                  <div className="mt-8 flex flex-wrap justify-center gap-3">
                    <Link to="/register" className="btn btn-lime btn-lg btn-sheen">Get started <ArrowRight size={18} aria-hidden="true" /></Link>
                    <Link to="/login" className="btn btn-on-dark btn-lg">Sign in</Link>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </section>
      </main>

      <footer className="pb-10 pt-6">
        <div className="page-wrap">
          <div className="grid gap-9 border-b pb-9 sm:grid-cols-2 lg:grid-cols-4" style={{ borderColor: 'var(--border)' }}>
            <div>
              <NavBrand onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} />
              <p className="mt-4 max-w-xs text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
                Smart-bin composting and a circular compost marketplace for housing societies. Recorded data first; no invented claims.
              </p>
            </div>
            <div>
              <p className="eyebrow mb-3">Explore</p>
              <ul className="space-y-2 text-sm">
                {NAV_LINKS.map((l) => <li key={l.id}><button type="button" onClick={() => scrollToId(l.id)} className="transition-colors hover:underline" style={{ color: 'var(--text-2)' }}>{l.label}</button></li>)}
              </ul>
            </div>
            <div>
              <p className="eyebrow mb-3">Contact</p>
              <ul className="space-y-2 text-sm" style={{ color: 'var(--text-2)' }}>
                <li>[Society contact name placeholder]</li>
                <li>[Contact email placeholder]</li>
                <li>[Contact phone placeholder]</li>
                <li>Team: [Team name placeholder]</li>
              </ul>
            </div>
            <div>
              <p className="eyebrow mb-3">Privacy note</p>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
                Personal data is minimal: accounts use a phone or email to sign in, while deposits and public passports use a pseudonymous household code. Residents can view what is stored and request deletion from the top-bar Privacy panel. Public passports contain no personal data.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-2 pt-6 text-[11px] sm:flex-row sm:items-center sm:justify-between" style={{ color: 'var(--muted)' }}>
            <p>© {new Date().getFullYear()} CompostIQ · A Quasar 5.0 (PS02 Waste Management) project. Contact and team details are placeholders.</p>
            <p>Estimates are model-based and labelled; no nutrient, organic or edible-crop claim is made. Check the Fertiliser Control Order before any real quality claim.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
