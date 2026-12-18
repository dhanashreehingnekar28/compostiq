export const money = (n) => {
  const value = Number(n || 0);
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: value % 1 === 0 ? 0 : 2 })}`;
};

export const kg = (n, digits = 2) => {
  const value = Number(n);
  if (!Number.isFinite(value)) return '—';
  return `${Number(value.toFixed(digits))} kg`;
};

export const num = (n, digits = 1) => {
  const value = Number(n);
  if (!Number.isFinite(value)) return '—';
  return String(Number(value.toFixed(digits)));
};

export const fmtDate = (d, opts = {}) => {
  if (!d) return '—';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', ...opts });
};

export const fmtDateTime = (d) => {
  if (!d) return '—';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}, ${date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
};

export const fmtTime = (d) => {
  if (!d) return '—';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

export const relativeTime = (d) => {
  if (!d) return 'Never';
  const date = new Date(d);
  const diff = Date.now() - date.getTime();
  const abs = Math.abs(diff);
  const suffix = diff >= 0 ? 'ago' : 'from now';
  if (abs < 45000) return diff >= 0 ? 'just now' : 'in a moment';
  const mins = Math.round(abs / 60000);
  if (mins < 60) return `${mins} min ${suffix}`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ${suffix}`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ${suffix}`;
  return fmtDate(d);
};

export const countdown = (ms) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
};

export const titleCase = (s) => {
  if (!s) return '';
  return String(s).replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

export const statusTone = (status) => {
  const s = String(status || '').toLowerCase();
  if (['verified', 'active', 'online', 'delivered', 'approved', 'confirmed', 'collected', 'harvested', 'in_stock', 'resolved', 'ok'].includes(s)) return 'green';
  if (['pending', 'pending_approval', 'requested', 'onboarding', 'stale', 'paused', 'acknowledged', 'medium', 'simulated', 'warning'].includes(s)) return 'amber';
  if (['flagged', 'inactive', 'cancelled', 'rejected', 'removed', 'offline', 'fault', 'high', 'danger', 'critical', 'disputed'].includes(s)) return 'red';
  if (['dispatched', 'curing', 'ready for harvest', 'ready_for_harvest', 'info', 'low'].includes(s)) return 'blue';
  return 'gray';
};

export const roleHome = (role) => {
  switch (role) {
    case 'resident': return '/app/home';
    case 'operator': return '/app/dashboard';
    case 'society_admin': return '/app/overview';
    case 'buyer': return '/app/shop';
    case 'platform_admin': return '/app/overview';
    default: return '/login';
  }
};

export const roleLabel = (role) => ({
  resident: 'Resident',
  operator: 'Processing Operator',
  society_admin: 'Society Administrator',
  buyer: 'Buyer',
  platform_admin: 'Platform Administrator',
}[role] || role);

export const MATERIAL_OPTIONS = ['paper', 'plastic', 'glass', 'metal', 'e-waste', 'clothes'];
export const formatMaterial = (m) => ({ 'e-waste': 'E-waste' }[m] || titleCase(m));

export const pct = (n, digits = 0) => `${num(n, digits)}%`;

export function truncateMiddle(str, max = 16) {
  if (!str) return '';
  if (str.length <= max) return str;
  return `${str.slice(0, 6)}…${str.slice(-4)}`;
}
