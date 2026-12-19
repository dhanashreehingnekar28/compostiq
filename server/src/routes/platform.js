import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import {
  Alert,
  AuditLog,
  Batch,
  Device,
  DryWastePartner,
  Household,
  Listing,
  Order,
  Review,
  SensorReading,
  Society,
  User,
} from '../models.js';
import { authRequired, requireRole, sha256 } from '../middleware.js';
import { HttpError, asyncHandler, clamp, csvEscape, escapeRegex, isValidId, round } from '../utils.js';
import {
  PLATFORM_SETTING_KEYS,
  SETTING_META,
  computeDeviceStatus,
  getSettings,
  validateSettingValue,
  writeAudit,
} from '../services/core.js';
import { currentStage, estimateCo2, isBatchListable } from '../services/estimates.js';

const router = express.Router();
router.use(authRequired, requireRole('platform_admin'));

/* =============================== Overview ============================== */

router.get('/overview', asyncHandler(async (_req, res) => {
  const settings = await getSettings();
  const [societies, users, devices, batches, listings, orders, openOrders, openAlerts] = await Promise.all([
    Society.find().lean(),
    User.find().lean(),
    Device.find().lean(),
    Batch.find().lean(),
    Listing.find({ status: 'active' }).lean(),
    Order.find().lean(),
    Order.countDocuments({ status: { $in: ['Requested', 'Confirmed', 'Dispatched'] } }),
    Alert.countDocuments({ status: { $ne: 'resolved' } }),
  ]);

  const { Deposit } = await import('../models.js');
  const depositCount = await Deposit.countDocuments();
  const realDevices = devices.filter((d) => !d.simulation);
  const simDevices = devices.filter((d) => d.simulation);
  let online = 0;
  let onlineReal = 0;
  for (const d of devices) {
    const latest = await SensorReading.findOne({ deviceId: d.deviceId }).sort({ timestamp: -1 }).lean();
    const status = computeDeviceStatus(d, latest);
    if (status.code === 'online') {
      online += 1;
      if (!d.simulation) onlineReal += 1;
    }
  }
  const gmv = round(orders.filter((o) => o.status !== 'Cancelled').reduce((s, o) => s + (o.totalAmount || 0), 0), 2);
  const deliveredOrders = orders.filter((o) => o.status === 'Delivered').length;
  const processedKg = round(batches.reduce((s, b) => s + (b.startingWeightKg || 0), 0), 1);
  const producedKg = round(batches.reduce((s, b) => s + (b.harvest?.finalWeightKg || 0), 0), 1);

  // Active-listings snapshot per society for a compact network table.
  const perSociety = societies.map((s) => {
    const sDevices = devices.filter((d) => String(d.societyId) === String(s._id));
    const sBatches = batches.filter((b) => String(b.societyId) === String(s._id));
    const sOrders = orders.filter((o) => String(o.societyId) === String(s._id));
    return {
      id: String(s._id),
      name: s.name,
      code: s.code,
      area: s.area,
      city: s.city,
      status: s.status,
      shareBackPercent: s.shareBackPercent,
      users: users.filter((u) => String(u.societyId) === String(s._id) && u.active).length,
      devices: sDevices.length,
      simulatedDevices: sDevices.filter((d) => d.simulation).length,
      harvestedKg: round(sBatches.reduce((x, b) => x + (b.harvest?.finalWeightKg || 0), 0), 1),
      orders: sOrders.length,
      gmv: round(sOrders.filter((o) => o.status !== 'Cancelled').reduce((x, o) => x + (o.totalAmount || 0), 0), 2),
    };
  });

  res.json({
    societies: perSociety,
    totals: {
      societies: societies.length,
      activeSocieties: societies.filter((s) => s.status === 'Active').length,
      users: users.filter((u) => u.active).length,
      residents: users.filter((u) => u.active && u.role === 'resident').length,
      buyers: users.filter((u) => u.active && u.role === 'buyer').length,
      operators: users.filter((u) => u.active && u.role === 'operator').length,
      societyAdmins: users.filter((u) => u.active && u.role === 'society_admin').length,
      devices: devices.length,
      realDevices: realDevices.length,
      simulatedDevices: simDevices.length,
      devicesOnline: online,
      realDevicesOnline: onlineReal,
      batches: batches.length,
      activeListings: listings.length,
      activeListingKg: round(listings.reduce((s, l) => s + l.availableKg, 0), 1),
      orders: orders.length,
      openOrders,
      deliveredOrders,
      gmv,
      deposits: depositCount,
      openAlerts,
    },
    impact: {
      processedKg,
      producedKg,
      co2Avoided: estimateCo2(processedKg, settings),
      note: 'Platform totals include Demo data and simulated devices where present. CO₂e is an estimate only.',
    },
  });
}));

/* =============================== Societies ============================= */

router.get('/societies', asyncHandler(async (_req, res) => {
  const societies = await Society.find().sort({ name: 1 }).lean();
  res.json({
    societies: societies.map((s) => ({
      id: String(s._id),
      name: s.name,
      code: s.code,
      area: s.area,
      city: s.city,
      address: s.address,
      status: s.status,
      shareBackPercent: s.shareBackPercent,
      autoStirEnabled: s.autoStirEnabled !== false,
      seededDemo: Boolean(s.seededDemo),
      createdAt: s.createdAt,
    })),
  });
}));

const societyCreateSchema = z.object({
  name: z.string().trim().min(3, 'Society name is required').max(120),
  code: z.string().trim().min(3, 'Code must be at least 3 characters').max(24).regex(/^[A-Za-z0-9-]+$/, 'Code can use letters, numbers and dashes only'),
  area: z.string().trim().max(80).optional().default(''),
  city: z.string().trim().max(80).optional().default(''),
  address: z.string().trim().max(200).optional().default(''),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});

router.post('/societies', asyncHandler(async (req, res) => {
  const parsed = societyCreateSchema.safeParse(req.body || {});
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid society details');
  const code = parsed.data.code.toUpperCase();
  const exists = await Society.findOne({ code }).lean();
  if (exists) throw new HttpError(409, 'A society with this code already exists');
  const society = await Society.create({
    ...parsed.data,
    code,
    location: { lat: parsed.data.lat ?? null, lng: parsed.data.lng ?? null },
    // Onboarding defaults: share-back stays OFF until the Society Administrator sets it.
    status: 'Onboarding',
    shareBackPercent: 0,
  });
  await writeAudit({ req, action: 'society.create', targetType: 'Society', targetId: society._id, details: { name: society.name, code: society.code } });
  res.status(201).json({ society: { id: String(society._id), name: society.name, code: society.code, status: society.status, shareBackPercent: 0 } });
}));

router.patch('/societies/:id', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Society not found');
  const society = await Society.findById(req.params.id);
  if (!society) throw new HttpError(404, 'Society not found');
  const status = req.body?.status;
  if (status !== undefined) {
    if (!['Active', 'Onboarding', 'Inactive'].includes(status)) throw new HttpError(422, 'Status must be Active, Onboarding or Inactive');
    society.status = status;
  }
  for (const key of ['name', 'area', 'city', 'address']) {
    if (typeof req.body?.[key] === 'string' && req.body[key].trim()) society[key] = req.body[key].trim().slice(0, 160);
  }
  if (req.body?.autoStirEnabled !== undefined) {
    if (typeof req.body.autoStirEnabled !== 'boolean') throw new HttpError(422, 'autoStirEnabled must be true or false');
    society.autoStirEnabled = req.body.autoStirEnabled;
  }
  await society.save();
  await writeAudit({ req, action: 'society.update', targetType: 'Society', targetId: society._id, societyId: society._id, details: { status: society.status, autoStirEnabled: society.autoStirEnabled !== false } });
  res.json({ society: { id: String(society._id), name: society.name, code: society.code, status: society.status, autoStirEnabled: society.autoStirEnabled !== false } });
}));

/* ================================ Devices ============================== */

router.get('/devices', asyncHandler(async (_req, res) => {
  const devices = await Device.find().sort({ createdAt: 1 }).lean();
  const societies = await Society.find().select('name code').lean();
  const socMap = new Map(societies.map((s) => [String(s._id), s]));
  const out = [];
  for (const d of devices) {
    const latest = await SensorReading.findOne({ deviceId: d.deviceId }).sort({ timestamp: -1 }).lean();
    out.push({
      deviceId: d.deviceId,
      name: d.name,
      location: d.location,
      society: socMap.get(String(d.societyId)) || null,
      simulation: d.simulation,
      active: d.active,
      emergencyStop: d.emergencyStop,
      apiKeyLast4: d.apiKeyLast4,
      apiKeyCreatedAt: d.apiKeyCreatedAt,
      firmware: d.firmware || '',
      lastSeenAt: d.lastSeenAt,
      status: computeDeviceStatus(d, latest),
      latestReading: latest ? { temperature: latest.temperature, moisture: latest.moisture, weightKg: latest.weightKg, timestamp: latest.timestamp, source: latest.source } : null,
    });
  }
  res.json({ devices: out });
}));

function generateDeviceKey() {
  const raw = `ciq_${crypto.randomBytes(24).toString('base64url')}`;
  return { raw, hash: sha256(raw), last4: raw.slice(-4) };
}

const deviceRegisterSchema = z.object({
  societyId: z.string().min(1),
  deviceId: z.string().trim().min(3, 'Device ID is required').max(40).regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, dashes or underscores only'),
  name: z.string().trim().min(2, 'Name is required').max(80),
  location: z.string().trim().max(120).optional().default(''),
  simulation: z.boolean().optional().default(false),
});

router.post('/devices', asyncHandler(async (req, res) => {
  const parsed = deviceRegisterSchema.safeParse(req.body || {});
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid device details');
  if (!isValidId(parsed.data.societyId)) throw new HttpError(422, 'Choose a society');
  const society = await Society.findById(parsed.data.societyId).lean();
  if (!society) throw new HttpError(404, 'Society not found');
  const exists = await Device.findOne({ deviceId: parsed.data.deviceId }).lean();
  if (exists) throw new HttpError(409, 'A device with this ID is already registered');
  const key = generateDeviceKey();
  const device = await Device.create({
    societyId: society._id,
    deviceId: parsed.data.deviceId,
    name: parsed.data.name,
    location: parsed.data.location,
    simulation: parsed.data.simulation,
    apiKeyHash: key.hash,
    apiKeyLast4: key.last4,
    apiKeyCreatedAt: new Date(),
  });
  await writeAudit({ req, action: 'device.register', targetType: 'Device', targetId: device.deviceId, societyId: society._id, details: { deviceId: device.deviceId, simulation: device.simulation } });
  res.status(201).json({
    device: { deviceId: device.deviceId, name: device.name, societyId: String(society._id), simulation: device.simulation, apiKeyLast4: key.last4 },
    apiKey: key.raw,
    note: 'Copy this key now. It is stored only as a hash and cannot be shown again.',
  });
}));

router.post('/devices/:deviceId/rotate-key', asyncHandler(async (req, res) => {
  const device = await Device.findOne({ deviceId: String(req.params.deviceId) });
  if (!device) throw new HttpError(404, 'Device not found');
  const key = generateDeviceKey();
  device.apiKeyHash = key.hash;
  device.apiKeyLast4 = key.last4;
  device.apiKeyCreatedAt = new Date();
  await device.save();
  await writeAudit({ req, action: 'device.rotate_key', targetType: 'Device', targetId: device.deviceId, societyId: device.societyId, details: { deviceId: device.deviceId } });
  res.json({ apiKey: key.raw, apiKeyLast4: key.last4, note: 'The previous key no longer works. Copy this key now; it cannot be shown again.' });
}));

router.patch('/devices/:deviceId', asyncHandler(async (req, res) => {
  const device = await Device.findOne({ deviceId: String(req.params.deviceId) });
  if (!device) throw new HttpError(404, 'Device not found');
  if (typeof req.body?.simulation === 'boolean') device.simulation = req.body.simulation;
  if (typeof req.body?.active === 'boolean') device.active = req.body.active;
  if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) device.name = req.body.name.trim().slice(0, 80);
  if (typeof req.body?.location === 'string') device.location = req.body.location.trim().slice(0, 120);
  await device.save();
  await writeAudit({ req, action: 'device.update', targetType: 'Device', targetId: device.deviceId, societyId: device.societyId, details: { simulation: device.simulation, active: device.active } });
  res.json({ device: { deviceId: device.deviceId, simulation: device.simulation, active: device.active, name: device.name, location: device.location } });
}));

// Emergency stop is the only hardware action available to the Platform Administrator.
router.post('/devices/:deviceId/emergency-stop', asyncHandler(async (req, res) => {
  const device = await Device.findOne({ deviceId: String(req.params.deviceId) });
  if (!device) throw new HttpError(404, 'Device not found');
  const now = new Date();
  device.emergencyStop = true;
  device.emergencyStopAt = now;
  device.emergencyStopBy = req.user._id;
  let cancelled = 0;
  for (const cmd of device.commands || []) {
    if (cmd.status === 'pending') {
      cmd.status = 'cancelled';
      cmd.ackedAt = now;
      cmd.detail = 'Cancelled by platform emergency stop';
      cancelled += 1;
    }
  }
  await device.save();
  const batch = await Batch.findOne({ societyId: device.societyId, deviceId: device.deviceId, harvest: null }).sort({ date: -1 });
  if (batch) {
    batch.events.push({ type: 'emergency_stop', title: 'Emergency stop activated by Platform Administrator', at: now, by: req.user._id, byName: req.user.name, data: { simulated: device.simulation, platform: true } });
    await batch.save();
  }
  await writeAudit({
    req,
    action: 'device_command',
    targetType: 'Device',
    targetId: device.deviceId,
    societyId: device.societyId,
    details: { command: 'emergency_stop', simulated: device.simulation, platform: true, cancelledCommands: cancelled },
  });
  const { notifyRole } = await import('../services/core.js');
  await notifyRole(device.societyId, ['operator'], {
    type: 'alert',
    title: `Emergency stop activated on ${device.deviceId}`,
    body: 'The Platform Administrator activated the emergency stop. Inspect the unit before resetting it.',
    link: '/app/controls',
  });
  res.json({ ok: true, deviceId: device.deviceId, emergencyStop: true, emergencyStopAt: now, cancelledCommands: cancelled, message: 'Emergency stop active. The unit operator must inspect the unit before resetting.' });
}));

/* ============================ Dry-waste partners ======================= */

router.get('/partners', asyncHandler(async (_req, res) => {
  const partners = await DryWastePartner.find().sort({ createdAt: -1 }).lean();
  res.json({ partners: partners.map((p) => ({ ...p, id: String(p._id), _id: undefined })) });
}));

const partnerSchema = z.object({
  name: z.string().trim().min(2, 'Partner name is required').max(100),
  areas: z.array(z.string().trim().min(1)).max(20).optional().default([]),
  materials: z.array(z.enum(['paper', 'plastic', 'glass', 'metal', 'e-waste', 'clothes'])).optional().default([]),
  type: z.enum(['pickup', 'dropoff']).optional().default('dropoff'),
  contactPhone: z.string().trim().max(24).optional().default(''),
  bookingUrl: z.string().trim().max(200).optional().default(''),
  address: z.string().trim().max(200).optional().default(''),
});

router.post('/partners', asyncHandler(async (req, res) => {
  const parsed = partnerSchema.safeParse(req.body || {});
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid partner details');
  if (!parsed.data.materials.length) throw new HttpError(422, 'Select at least one accepted material');
  if (parsed.data.bookingUrl && !/^https?:\/\//i.test(parsed.data.bookingUrl)) throw new HttpError(422, 'Booking link must start with http:// or https://');
  // Newly added partners stay hidden until the Platform Administrator confirms them.
  const partner = await DryWastePartner.create({ ...parsed.data, status: 'hidden' });
  await writeAudit({ req, action: 'partner.create', targetType: 'DryWastePartner', targetId: partner._id, details: { name: partner.name } });
  res.status(201).json({ partner: { ...partner.toObject(), id: String(partner._id) } });
}));

router.patch('/partners/:id', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Partner not found');
  const partner = await DryWastePartner.findById(req.params.id);
  if (!partner) throw new HttpError(404, 'Partner not found');
  const parsed = partnerSchema.partial().safeParse(req.body || {});
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid partner details');
  if (parsed.data.bookingUrl && !/^https?:\/\//i.test(parsed.data.bookingUrl)) throw new HttpError(422, 'Booking link must start with http:// or https://');
  if (parsed.data.materials && !parsed.data.materials.length) throw new HttpError(422, 'Select at least one accepted material');
  Object.assign(partner, parsed.data);
  // Any edit sends the partner back for confirmation so stale contact details are never shown to residents.
  if (partner.status === 'confirmed') {
    partner.status = 'hidden';
    partner.confirmedOn = null;
    partner.confirmedBy = null;
    partner.confirmedByName = '';
  }
  await partner.save();
  await writeAudit({ req, action: 'partner.update', targetType: 'DryWastePartner', targetId: partner._id, details: { name: partner.name } });
  res.json({ partner: { ...partner.toObject(), id: String(partner._id) } });
}));

router.post('/partners/:id/confirm', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Partner not found');
  const partner = await DryWastePartner.findById(req.params.id);
  if (!partner) throw new HttpError(404, 'Partner not found');
  partner.status = 'confirmed';
  partner.confirmedOn = new Date();
  partner.confirmedBy = req.user._id;
  partner.confirmedByName = req.user.name;
  await partner.save();
  await writeAudit({ req, action: 'partner.confirm', targetType: 'DryWastePartner', targetId: partner._id, details: { name: partner.name } });
  res.json({ partner: { ...partner.toObject(), id: String(partner._id) } });
}));

router.post('/partners/:id/hide', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Partner not found');
  const partner = await DryWastePartner.findById(req.params.id);
  if (!partner) throw new HttpError(404, 'Partner not found');
  partner.status = 'hidden';
  await partner.save();
  await writeAudit({ req, action: 'partner.hide', targetType: 'DryWastePartner', targetId: partner._id, details: { name: partner.name } });
  res.json({ partner: { ...partner.toObject(), id: String(partner._id) } });
}));

/* ================================= Users =============================== */

const ROLE_LABELS = {
  resident: 'Resident',
  operator: 'Processing Operator',
  society_admin: 'Society Administrator',
  buyer: 'Buyer',
  platform_admin: 'Platform Administrator',
};

router.get('/users', asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.role) filter.role = String(req.query.role);
  if (req.query.societyId && isValidId(req.query.societyId)) filter.societyId = req.query.societyId;
  if (req.query.status === 'active') filter.active = true;
  if (req.query.status === 'inactive') filter.active = false;
  const q = String(req.query.q || '').trim();
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { phone: rx }, { email: rx }, { organisation: rx }];
  }
  const users = await User.find(filter).sort({ createdAt: -1 }).limit(500).lean();
  const societies = await Society.find().select('name code').lean();
  const socMap = new Map(societies.map((s) => [String(s._id), s]));
  const households = await Household.find({ userId: { $in: users.map((u) => u._id) } }).select('userId code').lean();
  const hhMap = new Map(households.map((h) => [String(h.userId), h.code]));
  res.json({
    users: users.map((u) => ({
      id: String(u._id),
      name: u.name,
      role: u.role,
      roleLabel: ROLE_LABELS[u.role] || u.role,
      email: u.email || '',
      phone: u.phone,
      organisation: u.organisation || '',
      society: u.societyId ? socMap.get(String(u.societyId)) || null : null,
      householdCode: hhMap.get(String(u._id)) || null,
      active: u.active,
      anonymisedAt: u.anonymisedAt,
      seededDemo: Boolean(u.seededDemo),
      createdAt: u.createdAt,
    })),
    societies: societies.map((s) => ({ id: String(s._id), name: s.name, code: s.code })),
    roleLabels: ROLE_LABELS,
  });
}));

router.get('/users/:id/history', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'User not found');
  const user = await User.findById(req.params.id).lean();
  if (!user) throw new HttpError(404, 'User not found');
  const logs = await AuditLog.find({ actorId: user._id }).sort({ createdAt: -1 }).limit(80).lean();
  let household = null;
  if (user.role === 'resident') {
    const h = await Household.findOne({ userId: user._id }).lean();
    if (h) household = { code: h.code, active: h.active };
  }
  res.json({
    user: {
      id: String(user._id),
      name: user.name,
      role: user.role,
      roleLabel: ROLE_LABELS[user.role] || user.role,
      active: user.active,
      phone: user.phone,
      email: user.email || '',
      createdAt: user.createdAt,
      anonymisedAt: user.anonymisedAt,
    },
    household,
    history: logs.map((l) => ({
      id: String(l._id),
      action: l.action,
      targetType: l.targetType,
      targetId: l.targetId,
      details: l.details,
      ip: l.ip,
      createdAt: l.createdAt,
    })),
  });
}));

const userPatchSchema = z.object({
  role: z.enum(['resident', 'operator', 'society_admin', 'buyer', 'platform_admin']).optional(),
  societyId: z.string().nullable().optional(),
  active: z.boolean().optional(),
  note: z.string().trim().max(300).optional(),
});

router.patch('/users/:id', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'User not found');
  const parsed = userPatchSchema.safeParse(req.body || {});
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid user update');
  const user = await User.findById(req.params.id);
  if (!user) throw new HttpError(404, 'User not found');
  const self = String(user._id) === String(req.user._id);

  if (parsed.data.active === false) {
    if (self) throw new HttpError(409, 'You cannot deactivate your own account');
    if (user.role === 'platform_admin') {
      const otherAdmins = await User.countDocuments({ role: 'platform_admin', active: true, _id: { $ne: user._id } });
      if (otherAdmins === 0) throw new HttpError(409, 'At least one active Platform Administrator is required');
    }
  }
  if (parsed.data.role && parsed.data.role !== user.role) {
    if (self) throw new HttpError(409, 'You cannot change your own role');
    if (user.role === 'platform_admin' && parsed.data.role !== 'platform_admin') {
      const otherAdmins = await User.countDocuments({ role: 'platform_admin', active: true, _id: { $ne: user._id } });
      if (otherAdmins === 0) throw new HttpError(409, 'At least one active Platform Administrator is required');
    }
    user.role = parsed.data.role;
  }
  if (parsed.data.societyId !== undefined) {
    if (parsed.data.societyId === null || parsed.data.societyId === '') user.societyId = null;
    else if (isValidId(parsed.data.societyId)) {
      const s = await Society.findById(parsed.data.societyId).lean();
      if (!s) throw new HttpError(404, 'Society not found');
      user.societyId = s._id;
    } else throw new HttpError(422, 'Invalid society');
  }
  if (parsed.data.active !== undefined) user.active = parsed.data.active;
  if (!user.active || parsed.data.role) user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  if (!user.active) {
    const { RefreshSession } = await import('../models.js');
    await RefreshSession.deleteMany({ userId: user._id });
  }
  await writeAudit({
    req,
    action: 'user.update',
    targetType: 'User',
    targetId: user._id,
    details: { role: user.role, active: user.active, societyId: user.societyId ? String(user.societyId) : null, note: parsed.data.note || '' },
  });
  res.json({ user: { id: String(user._id), name: user.name, role: user.role, active: user.active, societyId: user.societyId ? String(user.societyId) : null } });
}));

/* =========================== Marketplace moderation ==================== */

router.get('/marketplace', asyncHandler(async (_req, res) => {
  const listings = await Listing.find().sort({ createdAt: -1 }).limit(300).lean();
  const societies = await Society.find().select('name code').lean();
  const socMap = new Map(societies.map((s) => [String(s._id), s]));
  const batches = await Batch.find({ batchId: { $in: [...new Set(listings.map((l) => l.batchId))] } }).select('batchId inspection harvest').lean();
  const batchMap = new Map(batches.map((b) => [b.batchId, b]));
  const settings = await getSettings();
  const reviews = await Review.find().sort({ createdAt: -1 }).limit(200).lean();
  const reviewListingIds = [...new Set(reviews.map((r) => String(r.listingId)))];
  const rListings = await Listing.find({ _id: { $in: reviewListingIds } }).select('title').lean();
  const listingTitleMap = new Map(rListings.map((l) => [String(l._id), l.title]));
  const disputedOrders = await Order.find({ $or: [{ disputed: true }, { status: 'Cancelled' }] }).sort({ updatedAt: -1 }).limit(60).lean();

  res.json({
    listings: listings.map((l) => {
      const batch = batchMap.get(l.batchId);
      return {
        id: String(l._id),
        title: l.title,
        batchId: l.batchId,
        society: socMap.get(String(l.societyId)) || null,
        sellerName: l.sellerName,
        sellerType: l.sellerType,
        pricePerKg: l.pricePerKg,
        quantityKg: l.quantityKg,
        availableKg: l.availableKg,
        reservedKg: l.reservedKg,
        soldKg: l.soldKg,
        status: l.status,
        rejectionReason: l.rejectionReason || '',
        removedReason: l.removedReason || '',
        seededDemo: Boolean(l.seededDemo),
        batchListable: batch ? isBatchListable(batch, settings) : false,
        createdAt: l.createdAt,
      };
    }),
    reviews: reviews.map((r) => ({
      id: String(r._id),
      rating: r.rating,
      comment: r.comment || '',
      listingTitle: listingTitleMap.get(String(r.listingId)) || 'Listing',
      hidden: r.hidden,
      hiddenReason: r.hiddenReason || '',
      seededDemo: Boolean(r.seededDemo),
      createdAt: r.createdAt,
    })),
    disputedOrders: disputedOrders.map((o) => ({
      id: String(o._id),
      orderNo: o.orderNo,
      status: o.status,
      totalAmount: o.totalAmount,
      sellerName: o.sellerName,
      buyerName: o.buyerName,
      cancelReason: o.cancelReason || '',
      disputed: Boolean(o.disputed),
      disputeNote: o.disputeNote || '',
      createdAt: o.createdAt,
    })),
  });
}));

router.post('/listings/:id/remove', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Listing not found');
  const listing = await Listing.findById(req.params.id);
  if (!listing) throw new HttpError(404, 'Listing not found');
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 3) throw new HttpError(422, 'Give a short moderation reason');
  if (listing.status === 'removed') throw new HttpError(409, 'Listing is already removed');
  const release = Number(listing.availableKg || 0);
  if (release > 0) {
    const { Batch } = await import('../models.js');
    await Batch.updateOne({ societyId: listing.societyId, batchId: listing.batchId }, { $inc: { unlistedKg: release } });
  }
  listing.availableKg = 0;
  listing.status = 'removed';
  listing.removedReason = `Moderated: ${reason}`.slice(0, 300);
  await listing.save();
  await writeAudit({ req, action: 'listing.moderate_remove', targetType: 'Listing', targetId: listing._id, societyId: listing.societyId, details: { reason, releasedKg: release } });
  const { notifyUser } = await import('../services/core.js');
  await notifyUser({
    userId: listing.sellerId,
    societyId: listing.societyId,
    type: 'moderation',
    title: 'A listing was removed by moderation',
    body: `${listing.title}: ${reason}`,
    link: '/app/shop?view=my-listings',
  });
  res.json({ ok: true, releasedKg: release });
}));

router.post('/listings/:id/restore', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Listing not found');
  const listing = await Listing.findById(req.params.id);
  if (!listing) throw new HttpError(404, 'Listing not found');
  if (listing.status !== 'removed') throw new HttpError(409, 'Only removed listings can be restored');
  const { Batch } = await import('../models.js');
  const batch = await Batch.findOne({ societyId: listing.societyId, batchId: listing.batchId }).lean();
  if (!batch) throw new HttpError(404, 'Batch not found');
  const settings = await getSettings();
  if (!isBatchListable(batch, settings)) throw new HttpError(409, 'This batch is not currently listable');
  const move = round(Math.max(0, listing.quantityKg - listing.reservedKg - listing.soldKg), 2);
  const moved = await Batch.findOneAndUpdate({ _id: batch._id, unlistedKg: { $gte: move } }, { $inc: { unlistedKg: -move } }, { new: true });
  if (!moved) throw new HttpError(409, 'Not enough unlisted batch stock to restore this listing');
  listing.availableKg = move;
  listing.status = 'active';
  listing.removedReason = '';
  listing.publishedAt = new Date();
  await listing.save();
  await writeAudit({ req, action: 'listing.moderate_restore', targetType: 'Listing', targetId: listing._id, societyId: listing.societyId, details: { movedKg: move } });
  res.json({ ok: true, movedKg: move });
}));

router.post('/reviews/:id/hide', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Review not found');
  const review = await Review.findById(req.params.id);
  if (!review) throw new HttpError(404, 'Review not found');
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 3) throw new HttpError(422, 'Give a short reason for hiding the review');
  review.hidden = true;
  review.hiddenReason = reason.slice(0, 300);
  await review.save();
  await writeAudit({ req, action: 'review.hide', targetType: 'Review', targetId: review._id, details: { reason } });
  res.json({ ok: true });
}));

router.post('/reviews/:id/unhide', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Review not found');
  const review = await Review.findById(req.params.id);
  if (!review) throw new HttpError(404, 'Review not found');
  review.hidden = false;
  review.hiddenReason = '';
  await review.save();
  await writeAudit({ req, action: 'review.unhide', targetType: 'Review', targetId: review._id });
  res.json({ ok: true });
}));

router.post('/orders/:id/dispute', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Order not found');
  const order = await Order.findById(req.params.id);
  if (!order) throw new HttpError(404, 'Order not found');
  const flag = req.body?.disputed !== false;
  const note = String(req.body?.note || '').trim().slice(0, 400);
  order.disputed = flag;
  order.disputeNote = flag ? note || 'Flagged for review by Platform Administrator' : '';
  await order.save();
  await writeAudit({ req, action: flag ? 'order.dispute_flag' : 'order.dispute_clear', targetType: 'Order', targetId: order._id, societyId: order.societyId, details: { orderNo: order.orderNo, note: order.disputeNote } });
  if (flag) {
    const { notifyUser } = await import('../services/core.js');
    await notifyUser({ userId: order.buyerId, societyId: order.societyId, type: 'order', title: `Order ${order.orderNo} flagged for review`, body: order.disputeNote, link: '/app/orders' });
    await notifyUser({ userId: order.sellerId, societyId: order.societyId, type: 'order', title: `Order ${order.orderNo} flagged for review`, body: order.disputeNote, link: '/app/orders' });
  }
  res.json({ order: { id: String(order._id), orderNo: order.orderNo, disputed: order.disputed, disputeNote: order.disputeNote } });
}));

/* ================================ Audit log ============================ */

async function queryAudit(req) {
  const filter = {};
  if (req.query.action) filter.action = { $regex: `^${escapeRegex(String(req.query.action))}` };
  if (req.query.actorRole) filter.actorRole = String(req.query.actorRole);
  if (req.query.societyId && isValidId(req.query.societyId)) filter.societyId = req.query.societyId;
  if (req.query.targetType) filter.targetType = String(req.query.targetType);
  if (req.query.from || req.query.to) {
    filter.createdAt = {};
    if (req.query.from) filter.createdAt.$gte = new Date(String(req.query.from));
    if (req.query.to) filter.createdAt.$lte = new Date(`${String(req.query.to)}T23:59:59.999Z`);
  }
  const q = String(req.query.q || '').trim();
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ actorName: rx }, { action: rx }, { targetId: rx }, { targetType: rx }];
  }
  return filter;
}

router.get('/audit', asyncHandler(async (req, res) => {
  const filter = await queryAudit(req);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = clamp(Number(req.query.limit) || 30, 5, 200);
  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  const societies = await Society.find().select('name code').lean();
  const socMap = new Map(societies.map((s) => [String(s._id), s]));
  res.json({
    logs: logs.map((l) => ({
      id: String(l._id),
      actorRole: l.actorRole,
      actorName: l.actorName,
      action: l.action,
      targetType: l.targetType,
      targetId: l.targetId,
      society: l.societyId ? socMap.get(String(l.societyId)) || null : null,
      details: l.details,
      ip: l.ip,
      createdAt: l.createdAt,
    })),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    societies: societies.map((s) => ({ id: String(s._id), name: s.name, code: s.code })),
  });
}));

router.get('/audit/export.csv', asyncHandler(async (req, res) => {
  const filter = await queryAudit(req);
  const logs = await AuditLog.find(filter).sort({ createdAt: -1 }).limit(5000).lean();
  const header = ['createdAt', 'actorRole', 'actorName', 'action', 'targetType', 'targetId', 'societyId', 'ip', 'details'].join(',');
  const lines = logs.map((l) =>
    [l.createdAt?.toISOString?.() || '', l.actorRole, l.actorName, l.action, l.targetType, l.targetId, l.societyId ? String(l.societyId) : '', l.ip, l.details].map(csvEscape).join(',')
  );
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="compostiq-audit-log.csv"');
  res.send([header, ...lines].join('\r\n'));
}));

/* ================================ Settings ============================= */

router.get('/settings', asyncHandler(async (_req, res) => {
  const values = await getSettings();
  const groups = {};
  for (const key of PLATFORM_SETTING_KEYS) {
    const meta = SETTING_META[key];
    if (!groups[meta.group]) groups[meta.group] = [];
    groups[meta.group].push({ key, value: values[key], ...meta });
  }
  res.json({ values, groups: Object.entries(groups).map(([group, items]) => ({ group, items })) });
}));

router.put('/settings', asyncHandler(async (req, res) => {
  const updates = req.body?.values;
  if (!updates || typeof updates !== 'object') throw new HttpError(422, 'Send a values object');
  const current = await getSettings();
  const next = { ...current };
  const changed = [];
  for (const [key, raw] of Object.entries(updates)) {
    if (!PLATFORM_SETTING_KEYS.includes(key)) throw new HttpError(422, `Unknown setting: ${key}`);
    const result = validateSettingValue(key, raw);
    if (!result.ok) throw new HttpError(422, result.message);
    if (result.value !== current[key]) {
      next[key] = result.value;
      changed.push({ key, from: current[key], to: result.value });
    }
  }
  if (next.moistureLow >= next.moistureHigh) throw new HttpError(422, 'Low moisture threshold must be below the high moisture threshold');
  if (next.moistureTarget < next.moistureLow || next.moistureTarget > next.moistureHigh) {
    throw new HttpError(422, 'Moisture target must sit inside the low–high moisture band');
  }
  const { Settings } = await import('../models.js');
  await Settings.findOneAndUpdate({ key: 'global' }, { $set: { values: next, updatedBy: req.user._id } }, { upsert: true });
  await writeAudit({ req, action: 'settings.update', targetType: 'Settings', targetId: 'global', details: { changed } });
  res.json({ values: next, changed });
}));

export default router;
