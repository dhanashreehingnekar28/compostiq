import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, animate } from 'framer-motion';
import {
  AlertCircle, ArrowUpDown, Check, CheckCircle2, ChevronDown, ChevronUp, Copy, Inbox,
  Info, Loader2, Search, Sparkles, TriangleAlert, X, XCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { useLocation } from 'react-router-dom';

export const cn = (...classes) => classes.filter(Boolean).join(' ');

/* ------------------------------- Badges -------------------------------- */
export function Badge({ children, tone = 'gray', className = '', title, icon: Icon }) {
  const toneClass = {
    green: 'badge-green', amber: 'badge-amber', red: 'badge-red', blue: 'badge-blue',
    gray: 'badge-gray', lime: 'badge-lime', compost: 'badge-compost', brand: 'badge-brand', outline: 'badge-outline',
  }[tone] || 'badge-gray';
  return (
    <span className={cn('badge', toneClass, className)} title={title}>
      {Icon ? <Icon size={12} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export function EstimateBadge({ className = '' }) {
  return (
    <span className={cn('badge badge-lime', className)} title="This is a model-based estimate, not a measurement. Reason and data are shown alongside.">
      <Sparkles size={12} aria-hidden="true" /> Estimate
    </span>
  );
}

export function DemoBadge({ label = 'Demo data', className = '' }) {
  return <span className={cn('badge badge-outline', className)} title="Seeded or simulated sample data, not a real-world record.">{label}</span>;
}

export function SourceBadge({ source, demo, simulation = false, className = '' }) {
  if (!source && !simulation) return null;
  // A simulated device must never be labelled as live hardware, even if a source is missing.
  if (simulation || source === 'simulated' || demo) {
    return <span className={cn('badge badge-outline', className)} title="Reading produced by the built-in simulator or seeded demo data, not a physical sensor.">Simulated</span>;
  }
  if (source === 'hardware') {
    return <span className={cn('badge badge-green', className)} title="Reading received from a physical ESP32 device over HTTP.">Live hardware</span>;
  }
  return <Badge tone="gray" className={className}>{source === 'device' ? 'Device deposit' : source === 'simulation' ? 'Simulated deposit' : source}</Badge>;
}

/* ------------------------------- Buttons ------------------------------- */
export function Button({ children, variant = 'primary', size = 'md', className = '', loading = false, disabled, icon: Icon, iconRight: IconRight, type = 'button', ...props }) {
  const variantClass = {
    primary: 'btn-primary', secondary: 'btn-secondary', ghost: 'btn-ghost', danger: 'btn-danger',
    dangerOutline: 'btn-danger-outline', lime: 'btn-lime',
  }[variant] || 'btn-primary';
  const sizeClass = size === 'sm' ? 'btn-sm' : size === 'lg' ? 'btn-lg' : '';
  return (
    <button type={type} className={cn('btn', variantClass, sizeClass, className)} disabled={disabled || loading} {...props}>
      {loading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : Icon ? <Icon size={size === 'sm' ? 14 : 16} aria-hidden="true" /> : null}
      {children}
      {IconRight && !loading ? <IconRight size={size === 'sm' ? 14 : 16} aria-hidden="true" /> : null}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className = '', variant = 'ghost', ...props }) {
  return (
    <button type="button" aria-label={label} title={label} className={cn('btn btn-icon', variant === 'secondary' ? 'btn-secondary' : 'btn-ghost', className)} {...props}>
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}

export function CopyButton({ text, label = 'Copy', className = '' }) {
  const { toast } = useApp();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="secondary"
      className={className}
      icon={copied ? Check : Copy}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          toast('Copied to clipboard', 'success');
          setTimeout(() => setCopied(false), 1800);
        } catch {
          toast('Could not access the clipboard. Select and copy manually.', 'error');
        }
      }}
    >
      {copied ? 'Copied' : label}
    </Button>
  );
}

/* ------------------------------- Surfaces ------------------------------ */
export function Card({ children, className = '', as: Tag = 'div', ...props }) {
  return <Tag className={cn('card', className)} {...props}>{children}</Tag>;
}

export function SectionHeader({ title, subtitle, action, icon: Icon, className = '' }) {
  return (
    <div className={cn('mb-4 flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h2 className="h2 flex items-center gap-2.5">
          {Icon ? (
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl" style={{ background: 'var(--brand)', color: 'var(--brand-contrast)' }} aria-hidden="true">
              <Icon size={16} />
            </span>
          ) : null}
          <span>{title}</span>
        </h2>
        {subtitle ? <p className="page-sub max-w-3xl">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, badge }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="page-title">{title}</h1>
          {badge}
        </div>
        {subtitle ? <p className="page-sub max-w-3xl">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </motion.div>
  );
}

export function StatCard({ label, value, prefix = '', suffix = '', decimals = 0, icon: Icon, tone = 'brand', hint, estimate = false, demo = false, delay = 0 }) {
  const reduce = useReducedMotion();
  const numeric = typeof value === 'number' && Number.isFinite(value);
  const mv = useMotionValue(numeric && !reduce ? 0 : numeric ? value : 0);
  const [display, setDisplay] = useState(numeric ? (reduce ? value : 0) : null);

  useEffect(() => {
    if (!numeric) return undefined;
    if (reduce) { setDisplay(value); return undefined; }
    const controls = animate(mv, value, {
      duration: 0.7,
      delay,
      ease: 'easeOut',
      onUpdate: (v) => setDisplay(v),
    });
    return () => controls.stop();
  }, [value, numeric, reduce, mv, delay]);

  const shown = numeric ? Number(display ?? 0).toLocaleString('en-IN', { maximumFractionDigits: decimals, minimumFractionDigits: decimals }) : value;
  const toneBg = {
    brand: 'var(--brand-soft)', lime: 'var(--accent-soft)', compost: 'var(--compost-soft)',
    blue: 'var(--info-soft)', red: 'var(--danger-soft)', amber: 'var(--warn-soft)',
  }[tone] || 'var(--brand-soft)';
  const toneFg = { brand: 'var(--brand)', lime: 'var(--accent-ink)', compost: 'var(--compost)', blue: 'var(--info)', red: 'var(--danger)', amber: 'var(--warn)' }[tone] || 'var(--brand)';

  return (
    <Card className="card-pad card-hover stat-glow h-full overflow-hidden" as={motion.div} initial={reduce ? false : { opacity: 0, y: 14, scale: 0.985 }} whileInView={{ opacity: 1, y: 0, scale: 1 }} viewport={{ once: true, amount: 0.2 }} transition={{ duration: 0.34, delay, ease: [0.22, 1, 0.36, 1] }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="stat-label">{label}</p>
            {estimate ? <EstimateBadge /> : null}
            {demo ? <DemoBadge /> : null}
          </div>
          <p className="stat-value mt-2.5 break-words tabular-nums">
            {numeric ? <span>{prefix}{shown}{suffix}</span> : <span>{value ?? '—'}</span>}
          </p>
        </div>
        {Icon ? (
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl transition-transform duration-300 group-hover:scale-105" style={{ background: toneBg, color: toneFg, boxShadow: `0 12px 24px -16px ${toneFg}` }}>
            <Icon size={20} aria-hidden="true" />
          </span>
        ) : null}
      </div>
      {hint ? <p className="mt-2.5 text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>{hint}</p> : null}
    </Card>
  );
}

/* --------------------------- Estimate display -------------------------- */
export function EstimateCard({ title, value, unit = '', score, reasons = [], data = [], children, icon: Icon, subtitle, compact = false }) {
  return (
    <div className="card-soft p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="h3 flex items-center gap-2">{Icon ? <Icon size={16} aria-hidden="true" /> : null}{title}</h3>
            <EstimateBadge />
          </div>
          {subtitle ? <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{subtitle}</p> : null}
        </div>
        {score != null ? <span className="badge badge-brand">Score {Math.round(score)}/100</span> : null}
      </div>
      {value != null ? (
        <p className="mt-3 font-heading text-2xl font-semibold" style={{ color: 'var(--text)' }}>
          {value}<span className="ml-1 text-sm font-medium" style={{ color: 'var(--muted)' }}>{unit}</span>
        </p>
      ) : null}
      {children}
      {reasons?.length ? (
        <div className="mt-3">
          <p className="eyebrow mb-1">Why this estimate</p>
          <ul className="list-disc space-y-1 pl-4 text-xs" style={{ color: 'var(--text-2)' }}>
            {reasons.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </div>
      ) : null}
      {data?.length ? (
        <div className={cn('mt-3 grid gap-2', compact ? 'grid-cols-1' : 'sm:grid-cols-2')}>
          {data.map((d, i) => (
            <div key={i} className="rounded-lg px-2.5 py-1.5 text-xs" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--muted)' }}>{d.label}</span>
                <span className="font-semibold" style={{ color: 'var(--text)' }}>{d.value}</span>
              </div>
              {d.source ? <div className="mt-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>{d.source}</div> : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function DataList({ items, className = '' }) {
  return (
    <dl className={cn('grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2', className)}>
      {items.filter(Boolean).map((it, i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs" style={{ color: 'var(--muted)' }}>{it.label}</dt>
          <dd className="break-words font-medium" style={{ color: 'var(--text)' }}>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------ Feedback ------------------------------- */
export function Spinner({ label = 'Loading', className = '' }) {
  return (
    <span role="status" className={cn('inline-flex items-center gap-2 text-sm', className)} style={{ color: 'var(--muted)' }}>
      <Loader2 size={18} className="animate-spin" aria-hidden="true" /> <span>{label}…</span>
    </span>
  );
}

export function LoadingBlock({ label = 'Loading', rows = 3 }) {
  return (
    <div className="space-y-3" role="status" aria-live="polite">
      <span className="sr-only">{label}…</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton h-20 w-full" />
      ))}
    </div>
  );
}

export function Skeleton({ className = '' }) {
  return <div className={cn('skeleton', className)} aria-hidden="true" />;
}

export function EmptyState({ icon: Icon = Inbox, title, message, action, className = '' }) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-3xl px-4 py-10 text-center', className)} style={{ border: '1px dashed var(--border-strong)', background: 'var(--surface-2)' }}>
      <span className="animate-float-soft grid h-14 w-14 place-items-center rounded-2xl" style={{ background: 'var(--surface)', color: 'var(--brand)', border: '1px solid var(--border)', boxShadow: 'var(--shadow-sm)' }}>
        <Icon size={24} aria-hidden="true" />
      </span>
      <h3 className="h3 mt-3">{title}</h3>
      {message ? <p className="mt-1 max-w-md text-sm" style={{ color: 'var(--muted)' }}>{message}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry, className = '' }) {
  return (
    <div className={cn('callout callout-danger flex flex-wrap items-center justify-between gap-3', className)} role="alert">
      <span className="flex items-start gap-2"><AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{message || 'Something went wrong.'}</span></span>
      {onRetry ? <Button size="sm" variant="secondary" onClick={onRetry}>Retry</Button> : null}
    </div>
  );
}

export function InlineAlert({ tone = 'info', title, children, className = '', icon: Icon }) {
  const cls = tone === 'warn' ? 'callout-warn' : tone === 'danger' ? 'callout-danger' : tone === 'success' ? 'callout-success' : tone === 'info' ? 'callout-info' : '';
  const DefaultIcon = tone === 'danger' ? XCircle : tone === 'warn' ? TriangleAlert : tone === 'success' ? CheckCircle2 : Info;
  const I = Icon || DefaultIcon;
  return (
    <div className={cn('callout flex items-start gap-2', cls, className)} role={tone === 'danger' ? 'alert' : undefined}>
      <I size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 text-sm">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={title ? 'mt-0.5 opacity-90' : ''}>{children}</div> : null}
      </div>
    </div>
  );
}

export function ToastViewport() {
  const { toasts, dismissToast } = useApp();
  const location = useLocation();
  const inApp = location.pathname.startsWith('/app');
  const iconFor = { success: CheckCircle2, error: XCircle, warn: TriangleAlert, info: Info };
  const toneStyle = {
    success: { color: 'var(--ok)', bg: 'var(--ok-soft)', border: 'color-mix(in srgb, var(--ok) 30%, transparent)' },
    error: { color: 'var(--danger)', bg: 'var(--danger-soft)', border: 'color-mix(in srgb, var(--danger) 30%, transparent)' },
    warn: { color: 'var(--warn)', bg: 'var(--warn-soft)', border: 'color-mix(in srgb, var(--warn) 30%, transparent)' },
    info: { color: 'var(--info)', bg: 'var(--info-soft)', border: 'color-mix(in srgb, var(--info) 25%, transparent)' },
  };
  // Bottom-left on desktop so toasts never cover right-side drawers, and under modals (z-90) so they never block a dialog's actions.
  return (
    <div className={cn('pointer-events-none fixed inset-x-0 bottom-4 z-[85] flex flex-col items-center gap-2 px-3 sm:inset-x-auto sm:left-4 sm:items-start', inApp && 'lg:left-[280px]')} aria-live="polite" aria-atomic="false">
      <AnimatePresence>
        {toasts.map((t) => {
          const Icon = iconFor[t.tone] || Info;
          const s = toneStyle[t.tone] || toneStyle.info;
          return (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.2 }}
              className="pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-2xl p-3 shadow-lift"
              style={{ background: 'var(--surface)', border: `1px solid ${s.border}`, color: 'var(--text)' }}
              role={t.tone === 'error' ? 'alert' : 'status'}
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl" style={{ background: s.bg, color: s.color }}>
                <Icon size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1 text-sm">
                {t.title ? <p className="font-semibold">{t.title}</p> : null}
                <p className="break-words" style={{ color: 'var(--text-2)' }}>{t.message}</p>
              </div>
              <button type="button" onClick={() => dismissToast(t.id)} aria-label="Dismiss notification" className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10">
                <X size={15} aria-hidden="true" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

/* --------------------------- Overlays: Modal --------------------------- */
export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md', className = '' }) {
  const titleId = useId();
  const panelRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = setTimeout(() => {
      const el = panelRef.current?.querySelector('input:not([type="hidden"]), select, textarea, button, [href]');
      el?.focus?.();
    }, 40);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
      clearTimeout(timer);
    };
  }, [open, onClose]);

  const widths = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' };
  return (
    <AnimatePresence>
      {open ? (
        <motion.div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-0 backdrop-blur-[3px] sm:items-center sm:p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className={cn('flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-[28px] sm:rounded-[28px]', widths[size] || widths.md, className)}
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: 'var(--shadow)' }}
            initial={{ y: 24, opacity: 0, scale: 0.985 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 16, opacity: 0, scale: 0.985 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-4" style={{ borderBottom: '1px solid var(--border)' }}>
              <div className="min-w-0">
                <h2 id={titleId} className="h2 break-words">{title}</h2>
                {subtitle ? <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{subtitle}</p> : null}
              </div>
              <button type="button" onClick={onClose} aria-label="Close dialog" className="btn btn-ghost btn-icon shrink-0"><X size={18} aria-hidden="true" /></button>
            </div>
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
            {footer ? <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3" style={{ borderTop: '1px solid var(--border)', background: 'var(--surface-2)' }}>{footer}</div> : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export function Drawer({ open, onClose, title, subtitle, children, footer, side = 'right', widthClass = 'sm:max-w-md' }) {
  const titleId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  const off = side === 'left' ? { x: '-100%' } : side === 'right' ? { x: '100%' } : { y: '100%' };
  return (
    <AnimatePresence>
      {open ? (
        <motion.div className="fixed inset-0 z-[80] bg-black/45 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className={cn('absolute bottom-0 top-0 flex w-full max-w-[92vw] flex-col', widthClass, side === 'left' ? 'left-0' : 'right-0')}
            style={{ background: 'var(--surface)', borderLeft: side === 'right' ? '1px solid var(--border)' : undefined, borderRight: side === 'left' ? '1px solid var(--border)' : undefined, boxShadow: 'var(--shadow)' }}
            initial={off}
            animate={{ x: 0, y: 0 }}
            exit={off}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-4" style={{ borderBottom: '1px solid var(--border)' }}>
              <div className="min-w-0">
                <h2 id={titleId} className="h2">{title}</h2>
                {subtitle ? <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{subtitle}</p> : null}
              </div>
              <button type="button" onClick={onClose} aria-label="Close panel" className="btn btn-ghost btn-icon shrink-0"><X size={18} aria-hidden="true" /></button>
            </div>
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
            {footer ? <div className="px-5 py-3" style={{ borderTop: '1px solid var(--border)', background: 'var(--surface-2)' }}>{footer}</div> : null}
          </motion.aside>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'primary', loading = false, confirmDisabled = false, children }) {
  return (
    <Modal
      open={open}
      onClose={loading ? () => {} : onClose}
      title={title}
      size="sm"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>{cancelLabel}</Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading} disabled={confirmDisabled}>{confirmLabel}</Button>
        </>
      )}
    >
      {message ? <p className="text-sm" style={{ color: 'var(--text-2)' }}>{message}</p> : null}
      {children ? <div className="mt-3">{children}</div> : null}
    </Modal>
  );
}

/* ------------------------------- Tabs ---------------------------------- */
/* Wiring for animated segmented controls (tabs and toggle groups). */
function SegmentedControl({ items, value, onChange, label = 'Views', className = '', groupRole = 'tablist', itemRole = 'tab' }) {
  const indicatorId = useId();
  const reduce = useReducedMotion();
  const isTabs = itemRole === 'tab';
  return (
    <div role={groupRole} aria-label={label} className={cn('segmented max-w-full', className)}>
      {items.map((t) => {
        const tabValue = t.value ?? t.id;
        const active = value === tabValue;
        return (
          <button
            key={tabValue}
            type="button"
            role={itemRole}
            {...(isTabs ? { 'aria-selected': active } : { 'aria-pressed': active })}
            onClick={() => onChange(tabValue)}
            className="whitespace-nowrap"
          >
            {active ? (
              <motion.span
                layoutId={`seg-indicator-${indicatorId}`}
                className="absolute inset-0 rounded-full"
                style={{ background: 'var(--surface)', boxShadow: 'var(--shadow-sm)' }}
                transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 460, damping: 36 }}
                aria-hidden="true"
              />
            ) : null}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {t.icon ? <t.icon size={14} aria-hidden="true" /> : null}
              {t.label}
              {t.count != null ? <span className="badge badge-gray !px-1.5 !py-0 !text-[10px]">{t.count}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Tabs({ tabs, value, onChange, label = 'Views', className = '' }) {
  return <SegmentedControl items={tabs} value={value} onChange={onChange} label={label} className={className} />;
}

/** Pill-style toggle group for filters that are not tabs. */
export function Segmented({ items, value, onChange, label = 'Options', className = '' }) {
  return <SegmentedControl items={items} value={value} onChange={onChange} label={label} className={className} groupRole="group" itemRole="button" />;
}

/** Animated wrapper for content that switches with a Tabs control. */
export function TabPanel({ panelKey, children, className = '' }) {
  return (
    <div key={String(panelKey)} className={cn('tab-enter', className)}>
      {children}
    </div>
  );
}

/* ----------------------------- DataTable ------------------------------- */
export function DataTable({ columns, rows, searchable = false, searchKeys, searchPlaceholder = 'Search…', empty, toolbar, initialSort = null, pageSize = 0, rowKey, dense = false, caption }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    let out = rows || [];
    const q = query.trim().toLowerCase();
    if (q) {
      const keys = searchKeys || columns.map((c) => c.key);
      out = out.filter((row) => keys.some((k) => String(getPath(row, k) ?? '').toLowerCase().includes(q)));
    }
    if (sort?.key) {
      const col = columns.find((c) => c.key === sort.key);
      const dir = sort.dir === 'asc' ? 1 : -1;
      out = [...out].sort((a, b) => {
        const va = col?.sortValue ? col.sortValue(a) : getPath(a, sort.key);
        const vb = col?.sortValue ? col.sortValue(b) : getPath(b, sort.key);
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
        return String(va).localeCompare(String(vb), undefined, { numeric: true }) * dir;
      });
    }
    return out;
  }, [rows, query, sort, columns, searchKeys]);

  useEffect(() => { setPage(1); }, [query, sort, rows]);

  const totalPages = pageSize > 0 ? Math.max(1, Math.ceil(filtered.length / pageSize)) : 1;
  const shown = pageSize > 0 ? filtered.slice((page - 1) * pageSize, page * pageSize) : filtered;

  const toggleSort = (key) => {
    setSort((prev) => {
      if (prev?.key !== key) return { key, dir: 'asc' };
      if (prev.dir === 'asc') return { key, dir: 'desc' };
      return null;
    });
  };

  return (
    <div>
      {(searchable || toolbar) ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {searchable ? (
            <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted)' }} aria-hidden="true" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={searchPlaceholder} aria-label={searchPlaceholder} className="input !pl-9" />
            </div>
          ) : null}
          {toolbar}
          {searchable && (rows?.length || 0) > 0 ? <span className="text-xs" style={{ color: 'var(--muted)' }}>{filtered.length} of {rows.length}</span> : null}
        </div>
      ) : null}
      {shown.length ? (
        <div className="table-wrap">
          <table className="data">
            {caption ? <caption className="sr-only">{caption}</caption> : null}
            <thead>
              <tr>
                {columns.map((c) => {
                  const sortable = c.sortable !== false && !c.noSort;
                  const active = sort?.key === c.key;
                  return (
                    <th key={c.key} scope="col" className={c.headerClassName || ''} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                      {sortable ? (
                        <button type="button" onClick={() => toggleSort(c.key)} className="inline-flex items-center gap-1 text-left uppercase tracking-wide hover:underline" style={{ color: 'inherit', font: 'inherit' }}>
                          {c.header}
                          {active ? (sort.dir === 'asc' ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />) : <ArrowUpDown size={12} className="opacity-45" aria-hidden="true" />}
                        </button>
                      ) : c.header}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, idx) => (
                <tr key={rowKey ? rowKey(row) : row.id || idx}>
                  {columns.map((c) => (
                    <td key={c.key} className={cn(dense ? '!py-2 !text-xs' : '', c.className || '')}>{c.render ? c.render(row) : formatCell(getPath(row, c.key))}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (empty || <EmptyState title="Nothing here yet" message={query ? 'No rows match your search.' : 'There is no data to show yet.'} />)}
      {pageSize > 0 && filtered.length > pageSize ? (
        <div className="mt-3 flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--muted)' }}>
          <span>Page {page} of {totalPages}</span>
          <div className="flex gap-1.5">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button>
            <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Next</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function getPath(obj, path) {
  if (!path) return undefined;
  return String(path).split('.').reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);
}

function formatCell(v) {
  if (v == null || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return v.toLocaleString('en-IN');
  return String(v);
}

/* ------------------------------ Timeline ------------------------------- */
export function Timeline({ items, className = '' }) {
  const reduce = useReducedMotion();
  if (!items?.length) return <p className="text-sm" style={{ color: 'var(--muted)' }}>No timeline entries yet.</p>;
  const dotColor = { green: 'var(--ok)', amber: 'var(--warn)', red: 'var(--danger)', blue: 'var(--info)', gray: 'var(--muted)' };
  return (
    <ol className={cn('relative space-y-4 pl-5', className)}>
      <span className="absolute bottom-2 left-[6px] top-2 w-px" style={{ background: 'linear-gradient(180deg, var(--brand), var(--border))' }} aria-hidden="true" />
      {items.map((it, i) => (
        <motion.li
          key={i}
          className="relative"
          initial={reduce ? false : { opacity: 0, x: -8 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, amount: 0.3 }}
          transition={{ duration: 0.28, delay: Math.min(i * 0.045, 0.28), ease: [0.22, 1, 0.36, 1] }}
        >
          <span className="absolute -left-5 top-1.5 h-3 w-3 rounded-full border-2" style={{ background: dotColor[it.tone] || 'var(--brand)', borderColor: 'var(--surface)', boxShadow: `0 0 0 3px color-mix(in srgb, ${dotColor[it.tone] || 'var(--brand)'} 18%, transparent)` }} aria-hidden="true" />
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>{it.title}</p>
            <time className="text-xs" style={{ color: 'var(--muted)' }}>{it.time}</time>
          </div>
          {it.by ? <p className="text-xs" style={{ color: 'var(--text-2)' }}>{it.by}</p> : null}
          {it.note ? <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{it.note}</p> : null}
        </motion.li>
      ))}
    </ol>
  );
}

/* ------------------------------ Stepper -------------------------------- */
export function Stepper({ steps, className = '' }) {
  const reduce = useReducedMotion();
  return (
    <ol className={cn('flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center', className)}>
      {steps.map((s, i) => (
        <motion.li
          key={i}
          className="flex min-w-0 flex-1 items-center gap-2"
          initial={reduce ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, delay: i * 0.05 }}
        >
          <motion.span
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold"
            style={{
              background: s.state === 'done' ? 'var(--brand)' : s.state === 'current' ? 'var(--accent)' : 'var(--surface-2)',
              color: s.state === 'done' ? 'var(--brand-contrast)' : s.state === 'current' ? '#17260c' : 'var(--muted)',
              border: s.state === 'pending' ? '1px solid var(--border-strong)' : '1px solid transparent',
              boxShadow: s.state === 'current' ? '0 0 0 4px color-mix(in srgb, var(--accent) 28%, transparent)' : undefined,
            }}
            animate={s.state === 'current' && !reduce ? { scale: [1, 1.08, 1] } : undefined}
            transition={s.state === 'current' ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' } : undefined}
            aria-hidden="true"
          >
            {s.state === 'done' ? <Check size={14} /> : i + 1}
          </motion.span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold" style={{ color: s.state === 'pending' ? 'var(--muted)' : 'var(--text)' }}>{s.label}</p>
            {s.sub ? <p className="truncate text-[11px]" style={{ color: 'var(--muted)' }}>{s.sub}</p> : null}
          </div>
          {i < steps.length - 1 ? <span className="mx-1 hidden h-px flex-1 sm:block" style={{ background: 'var(--border)' }} aria-hidden="true" /> : null}
        </motion.li>
      ))}
    </ol>
  );
}

/* ------------------------------- Charts -------------------------------- */
export function Sparkline({ data, dataKey = 'value', color = 'var(--brand)', height = 56, unit = '', label = 'Trend' }) {
  const reduce = useReducedMotion();
  if (!data?.length) return <div className="grid place-items-center text-xs" style={{ height, color: 'var(--muted)' }}>No readings yet</div>;
  const values = data.map((d) => Number(d[dataKey])).filter((v) => Number.isFinite(v));
  if (!values.length) return <div className="grid place-items-center text-xs" style={{ height, color: 'var(--muted)' }}>No readings yet</div>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const w = 160;
  const h = 44;
  const coords = data.map((d, i) => {
    const v = Number(d[dataKey]);
    const x = data.length === 1 ? w / 2 : (i / (data.length - 1)) * w;
    const y = h - ((v - min) / span) * (h - 6) - 3;
    return { x, y };
  });
  const path = coords.map((c, i) => `${i ? 'L' : 'M'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const last = coords[coords.length - 1];
  return (
    <div role="img" aria-label={`${label}: latest ${Number(values[values.length - 1]).toFixed(1)}${unit}, minimum ${min.toFixed(1)}${unit}, maximum ${max.toFixed(1)}${unit}`}>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={height} preserveAspectRatio="none" aria-hidden="true">
        <motion.path
          d={path}
          fill="none"
          stroke={color}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={reduce ? false : { pathLength: 0, opacity: 0.4 }}
          whileInView={{ pathLength: 1, opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
        />
        <motion.circle
          cx={last.x}
          cy={last.y}
          r="3"
          fill={color}
          initial={reduce ? false : { scale: 0 }}
          whileInView={{ scale: 1 }}
          viewport={{ once: true }}
          transition={{ delay: 0.55, type: 'spring', stiffness: 380, damping: 18 }}
        />
      </svg>
    </div>
  );
}

/* ------------------------------- Gauge --------------------------------- */
export function Gauge({ value, min = 0, max = 100, label, unit = '', zones = [], size = 140, formatValue }) {
  const reduce = useReducedMotion();
  const pctVal = Math.max(0, Math.min(1, (Number(value) - min) / (max - min || 1)));
  const radius = 52;
  const circumference = Math.PI * radius; // half circle
  const dash = circumference * pctVal;
  const display = formatValue ? formatValue(value) : Number.isFinite(Number(value)) ? Number(value).toFixed(1) : '—';
  const zone = zones.find((z) => (value ?? 0) >= z.from && (value ?? 0) < z.to);
  return (
    <motion.div
      className="flex flex-col items-center"
      role="meter"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Number.isFinite(Number(value)) ? Number(value) : undefined}
      aria-label={`${label}: ${display}${unit}`}
      initial={reduce ? false : { opacity: 0, scale: 0.94 }}
      whileInView={{ opacity: 1, scale: 1 }}
      viewport={{ once: true }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
    >
      <svg width={size} height={size * 0.62} viewBox="0 0 130 76" aria-hidden="true" style={{ filter: `drop-shadow(0 8px 14px color-mix(in srgb, ${zone?.color || 'var(--brand)'} 30%, transparent))` }}>
        <path d="M 13 65 A 52 52 0 0 1 117 65" fill="none" stroke="var(--surface-2)" strokeWidth="11" strokeLinecap="round" />
        <motion.path
          d="M 13 65 A 52 52 0 0 1 117 65"
          fill="none"
          stroke={zone?.color || 'var(--brand)'}
          strokeWidth="11"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference}`}
          initial={reduce ? false : { strokeDasharray: `0 ${circumference}` }}
          whileInView={{ strokeDasharray: `${dash} ${circumference}` }}
          viewport={{ once: true }}
          transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <p className="-mt-5 font-heading text-2xl font-semibold tabular-nums" style={{ color: 'var(--text)' }}>{display}<span className="ml-0.5 text-xs font-medium" style={{ color: 'var(--muted)' }}>{unit}</span></p>
      <p className="mt-1 text-xs font-medium" style={{ color: 'var(--muted)' }}>{label}</p>
    </motion.div>
  );
}

/* ------------------------------- Form bits ----------------------------- */
export function Field({ label, htmlFor, error, hint, children, className = '' }) {
  return (
    <div className={className}>
      {label ? <label htmlFor={htmlFor} className="label">{label}</label> : null}
      {children}
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      {hint && !error ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

export function Switch({ checked, onChange, label, description, disabled = false }) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <button type="button" id={id} role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className="relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50" style={{ background: checked ? 'var(--brand)' : 'var(--border-strong)' }}>
        <span className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200" style={{ transform: checked ? 'translateX(22px)' : 'translateX(2px)' }} />
      </button>
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-sm font-medium" style={{ color: 'var(--text)' }} onClick={() => !disabled && onChange(!checked)}>{label}</label>
        {description ? <p className="text-xs" style={{ color: 'var(--muted)' }}>{description}</p> : null}
      </div>
    </div>
  );
}

/* ----------------------------- Misc helpers ---------------------------- */
export function KeyValue({ items, cols = 2, className = '' }) {
  return (
    <dl className={cn('grid gap-3 text-sm', cols === 3 ? 'sm:grid-cols-3' : cols === 1 ? 'grid-cols-1' : 'sm:grid-cols-2', className)}>
      {items.filter(Boolean).map((it, i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs" style={{ color: 'var(--muted)' }}>{it.label}</dt>
          <dd className="mt-0.5 break-words font-medium" style={{ color: 'var(--text)' }}>{it.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Stars({ value = 0, count, size = 14 }) {
  const rounded = Math.round(Number(value) || 0);
  return (
    <span className="inline-flex items-center gap-1" aria-label={`${Number(value || 0).toFixed(1)} out of 5 stars${count != null ? `, ${count} reviews` : ''}`}>
      <span className="inline-flex" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((n) => (
          <svg key={n} width={size} height={size} viewBox="0 0 24 24" fill={n <= rounded ? '#e0a21a' : 'none'} stroke="#c98f12" strokeWidth="1.6"><path d="M12 2.5l2.9 6.2 6.8.8-5 4.7 1.3 6.7L12 17.6l-6 3.3 1.3-6.7-5-4.7 6.8-.8L12 2.5z" /></svg>
        ))}
      </span>
      <span className="text-xs" style={{ color: 'var(--muted)' }}>{Number(value || 0).toFixed(1)}{count != null ? ` (${count})` : ''}</span>
    </span>
  );
}

export function ToggleChip({ active, onClick, children, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn('rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-200 active:scale-95 hover:-translate-y-0.5', active ? 'badge-brand' : 'badge-outline', className)}
      style={{ border: '1px solid', borderColor: active ? 'transparent' : 'var(--border-strong)', boxShadow: active ? '0 10px 18px -14px var(--brand)' : undefined }}
    >
      {children}
    </button>
  );
}
