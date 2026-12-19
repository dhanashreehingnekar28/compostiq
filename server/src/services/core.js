import { AuditLog, Counter, Notification, Settings, Society, User } from '../models.js';
import { dayKey, haversineKm, round } from '../utils.js';

export const SETTING_DEFAULTS = {
  autoStirEnabled: true,
  stirIntervalHours: 24,
  moistureLow: 38,
  moistureHigh: 62,
  moistureTarget: 50,
  tempHigh: 65,
  tempLow: 15,
  weightAnomalyPct: 25,
  sprayPerRunLimitL: 2,
  sprayDailyLimitL: 5,
  motorRunSeconds: 30,
  motorDailyLimit: 6,
  minCuringDays: 7,
  maxBatchAgeDays: 45,
  co2FactorPerKg: 0.58,
};

export const SETTING_META = {
  autoStirEnabled: { label: 'Automatic stirring', type: 'boolean', group: 'Actuator interlocks', help: 'When ON, the server queues a stir automatically once the stirring interval has elapsed. The same interlocks as a manual stir apply (e-stop, limits, online, fault, pending command and the ESP32 lid switch).' },
  stirIntervalHours: { label: 'Stirring interval', unit: 'hours', min: 1, max: 168, group: 'Sensors & alerts', help: 'Hours between stirrings before a stirring-due alert or automatic stir is raised.' },
  moistureLow: { label: 'Low moisture threshold', unit: '%', min: 10, max: 70, group: 'Sensors & alerts', help: 'Below this, the bin is too dry and a controlled spray may be allowed.' },
  moistureHigh: { label: 'High moisture threshold', unit: '%', min: 30, max: 90, group: 'Sensors & alerts', help: 'Above this, the bin is too wet and dry material is recommended.' },
  moistureTarget: { label: 'Moisture target', unit: '%', min: 20, max: 80, group: 'Sensors & alerts', help: 'Used to judge whether a correction improved moisture.' },
  tempHigh: { label: 'High temperature alert', unit: '°C', min: 30, max: 90, group: 'Sensors & alerts', help: 'Above this, a high-temperature alert is raised.' },
  tempLow: { label: 'Low temperature alert', unit: '°C', min: 0, max: 35, group: 'Sensors & alerts', help: 'Below this, a low-temperature alert is raised.' },
  weightAnomalyPct: { label: 'Weight jump alert', unit: '%', min: 5, max: 100, group: 'Sensors & alerts', help: 'Deviation from expected bin weight that triggers a weight anomaly.' },
  sprayPerRunLimitL: { label: 'Spray per-run limit', unit: 'L', min: 0.1, max: 10, group: 'Actuator interlocks', help: 'Maximum water in one spray command.' },
  sprayDailyLimitL: { label: 'Spray daily limit', unit: 'L', min: 0.1, max: 30, group: 'Actuator interlocks', help: 'Maximum water per device per calendar day.' },
  motorRunSeconds: { label: 'Motor run timeout', unit: 's', min: 5, max: 120, group: 'Actuator interlocks', help: 'Maximum run time for one stirring command.' },
  motorDailyLimit: { label: 'Stirs per day', unit: 'stirs', min: 1, max: 24, group: 'Actuator interlocks', help: 'Maximum manual stir commands per device per day.' },
  minCuringDays: { label: 'Minimum curing days', unit: 'days', min: 1, max: 60, group: 'Quality & shop', help: 'A batch cannot be approved for harvest before this many curing days.' },
  maxBatchAgeDays: { label: 'Target batch duration', unit: 'days', min: 10, max: 120, group: 'Quality & shop', help: 'Used by the maturity estimate as the expected processing duration.' },
  co2FactorPerKg: { label: 'CO₂e planning factor', unit: 'kg CO₂e / kg', min: 0, max: 5, group: 'Quality & shop', help: 'Planning assumption used only for labelled environmental estimates. Not a verified emission factor.' },
};

export const PLATFORM_SETTING_KEYS = Object.keys(SETTING_DEFAULTS);

export async function getSettings() {
  const doc = await Settings.findOne({ key: 'global' }).lean();
  return { ...SETTING_DEFAULTS, ...(doc?.values || {}) };
}

export function validateSettingValue(key, value) {
  const meta = SETTING_META[key];
  if (!meta) return { ok: false, message: `Unknown setting: ${key}` };
  if (meta.type === 'boolean') {
    if (value === true || value === false) return { ok: true, value };
    if (value === 'true' || value === 'false') return { ok: true, value: value === 'true' };
    return { ok: false, message: `${meta.label} must be ON or OFF` };
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return { ok: false, message: `${key} must be a number` };
  if (num < meta.min || num > meta.max) {
    return { ok: false, message: `${meta.label} must be between ${meta.min} and ${meta.max} ${meta.unit}` };
  }
  return { ok: true, value: num };
}

export async function writeAudit({
  req = null,
  actor = null,
  actorId = null,
  actorRole = null,
  actorName = null,
  action,
  targetType = '',
  targetId = '',
  societyId = null,
  details = {},
}) {
  const a = actor || req?.user || null;
  try {
    await AuditLog.create({
      actorId: a?._id || actorId || null,
      actorRole: actorRole || a?.role || 'anonymous',
      actorName: actorName || a?.name || 'Anonymous',
      action,
      targetType,
      targetId: targetId ? String(targetId) : '',
      societyId: societyId || a?.societyId || null,
      details,
      ip: req?.ip || req?.headers?.['x-forwarded-for'] || '',
    });
  } catch (err) {
    // Auditing must never crash the business action, but keep the failure visible in logs.
    if (process.env.NODE_ENV !== 'test') console.error('[audit] failed to write', action, err.message);
  }
}

export async function notifyUser({ userId, societyId = null, type = 'info', title, body = '', link = '' }) {
  if (!userId) return null;
  return Notification.create({ userId, societyId, type, title, body, link });
}

export async function notifyRole(societyId, roles, payload) {
  if (!societyId) return;
  const users = await User.find({ societyId, role: { $in: roles }, active: true }).select('_id').lean();
  if (!users.length) return;
  await Notification.insertMany(
    users.map((u) => ({
      userId: u._id,
      societyId,
      type: payload.type || 'info',
      title: payload.title,
      body: payload.body || '',
      link: payload.link || '',
      read: false,
    }))
  );
}

export async function nextSequence(key) {
  const doc = await Counter.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  return doc.seq;
}

export function nextDayCounters(device) {
  const today = dayKey(new Date());
  const c = device.counters || {};
  if (c.date !== today) return { date: today, stirCount: 0, sprayLitres: 0 };
  return { date: today, stirCount: c.stirCount || 0, sprayLitres: c.sprayLitres || 0 };
}

export function computeDeviceStatus(device, latest) {
  if (latest?.fault) return { code: 'sensor_fault', label: 'Sensor fault' };
  if (!latest?.timestamp) return { code: 'offline', label: 'Offline' };
  const ageSec = (Date.now() - new Date(latest.timestamp).getTime()) / 1000;
  if (ageSec < 25) return { code: 'online', label: 'Online' };
  if (ageSec < 150) return { code: 'stale', label: 'Stale reading' };
  return { code: 'offline', label: 'Offline' };
}

export function getStirInfo(device, settings, now = new Date()) {
  const last = device.lastStirAt ? new Date(device.lastStirAt) : null;
  const intervalMs = settings.stirIntervalHours * 3600 * 1000;
  const nextAt = last ? new Date(last.getTime() + intervalMs) : new Date(now.getTime() - 1);
  const diffMs = nextAt.getTime() - now.getTime();
  const due = diffMs <= 0;
  return {
    lastStirAt: last,
    nextStirAt: nextAt,
    due,
    remainingMs: Math.max(0, diffMs),
    intervalHours: settings.stirIntervalHours,
  };
}

export function buyerCoords(user) {
  const addresses = user?.addresses || [];
  const def = addresses.find((a) => a.isDefault && a.lat != null && a.lng != null)
    || addresses.find((a) => a.lat != null && a.lng != null);
  return def ? { lat: def.lat, lng: def.lng } : null;
}

export function distanceFromUser(user, society) {
  const from = buyerCoords(user);
  const to = society?.location;
  if (!from || !to || to.lat == null || to.lng == null) return null;
  return haversineKm(from, to);
}

export async function getSocietyOfUser(user) {
  if (!user?.societyId) return null;
  return Society.findById(user.societyId).lean();
}

export function money(value) {
  return round(Number(value) || 0, 2);
}
