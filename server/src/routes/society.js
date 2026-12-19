import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import {
  Alert,
  Batch,
  Deposit,
  Device,
  Household,
  Listing,
  Order,
  PackagedBag,
  RefreshSession,
  ReuseRecord,
  Review,
  SensorReading,
  Society,
  User,
} from '../models.js';
import { authRequired, requireRole } from '../middleware.js';
import { HttpError, asyncHandler, clamp, monthKey, normalizePhone, round } from '../utils.js';
import {
  computeDeviceStatus,
  getSettings,
  getStirInfo,
  isAutoStirEnabled,
  nextSequence,
  notifyUser,
  writeAudit,
} from '../services/core.js';
import {
  computeQuality,
  computeShareBack,
  curingDaysOf,
  currentStage,
  estimateCo2,
  generateIntendedUse,
  getDepositStats,
  isBatchListable,
} from '../services/estimates.js';
import { buyerMatchesForBatch } from '../services/marketplace.js';
import { labReportFilePath, serializeLabReport } from '../services/labReports.js';

const router = express.Router();
router.use(authRequired, requireRole('society_admin'));

async function getSociety(req) {
  if (!req.user.societyId) throw new HttpError(403, 'No society is assigned to this account');
  const society = await Society.findById(req.user.societyId);
  if (!society) throw new HttpError(404, 'Society not found');
  return society;
}

async function latestForDevice(deviceId) {
  return SensorReading.findOne({ deviceId }).sort({ timestamp: -1 }).lean();
}

async function lastHardwareReadingForDevice(deviceId) {
  const row = await SensorReading.findOne({ deviceId, source: 'hardware', demo: { $ne: true } })
    .sort({ timestamp: -1 })
    .select('timestamp')
    .lean();
  return row?.timestamp || null;
}

function serializeAlert(a, deviceName = '') {
  return {
    id: String(a._id),
    deviceId: a.deviceId,
    deviceName,
    batchCode: a.batchCode || '',
    type: a.type,
    severity: a.severity,
    title: a.title,
    message: a.message,
    status: a.status,
    createdAt: a.createdAt,
    acknowledgedAt: a.acknowledgedAt,
    resolvedAt: a.resolvedAt,
    resolvedByName: a.resolvedByName || '',
  };
}

router.put('/auto-stir', asyncHandler(async (req, res) => {
  const enabled = req.body?.enabled;
  if (typeof enabled !== 'boolean') throw new HttpError(422, 'enabled must be true or false');
  const society = await getSociety(req);
  const before = isAutoStirEnabled(society);
  society.autoStirEnabled = enabled;
  await society.save();
  if (before !== enabled) {
    await writeAudit({
      req,
      action: 'society.auto_stir',
      targetType: 'Society',
      targetId: society._id,
      societyId: society._id,
      details: { enabled, automatic: true, scope: 'society' },
    });
  }
  res.json({ autoStir: { enabled: isAutoStirEnabled(society) }, changed: before !== enabled });
}));

/* =============================== Overview ============================== */

router.get('/overview', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const settings = await getSettings();
  const [devices, batches, deposits, orders, reuse, alertsAll] = await Promise.all([
    Device.find({ societyId: society._id, active: true }).lean(),
    Batch.find({ societyId: society._id }).sort({ date: -1 }).lean(),
    Deposit.find({ societyId: society._id }).select('weightKg timestamp batchId status').lean(),
    Order.find({ societyId: society._id }).lean(),
    ReuseRecord.find({ societyId: society._id }).lean(),
    Alert.find({ societyId: society._id }).sort({ createdAt: -1 }).lean(),
  ]);

  const deviceNameMap = new Map(devices.map((d) => [d.deviceId, d.name]));
  let unitsOnline = 0;
  const unitCards = [];
  for (const device of devices) {
    const latest = await latestForDevice(device.deviceId);
    const status = computeDeviceStatus(device, latest);
    if (status.code === 'online') unitsOnline += 1;
    const batch = batches.find((b) => b.deviceId === device.deviceId && !b.harvest) || null;
    unitCards.push({
      deviceId: device.deviceId,
      name: device.name,
      location: device.location,
      simulation: device.simulation,
      status,
      lastSeenAt: device.lastSeenAt,
      lastHardwareReadingAt: await lastHardwareReadingForDevice(device.deviceId),
      latestReading: latest ? { temperature: latest.temperature, moisture: latest.moisture, weightKg: latest.weightKg, timestamp: latest.timestamp, source: latest.source, demo: Boolean(latest.demo), batchId: latest.batchId || null } : null,
      currentBatch: batch ? { batchId: batch.batchId, stage: batch.stage } : null,
      emergencyStop: device.emergencyStop,
    });
  }

  const activeBatches = batches.filter((b) => !b.harvest);
  const inventoryKg = round(
    batches.reduce((s, b) => s + Math.max(0, (b.totalPackedKg || 0) - (b.soldKg || 0) - (b.reusedKg || 0)), 0),
    2
  );
  const openOrders = orders.filter((o) => ['Requested', 'Confirmed', 'Dispatched'].includes(o.status));
  const thisMonth = monthKey(new Date());
  const deliveredThisMonth = orders.filter((o) => {
    if (o.status !== 'Delivered') return false;
    const ev = [...(o.timeline || [])].reverse().find((t) => t.status === 'Delivered');
    return monthKey(ev?.at || o.updatedAt) === thisMonth;
  });
  const salesThisMonth = round(deliveredThisMonth.reduce((s, o) => s + (o.totalAmount || 0), 0), 2);

  const processedKg = round(batches.reduce((s, b) => s + (b.startingWeightKg || 0), 0), 2);
  const producedKg = round(batches.reduce((s, b) => s + (b.harvest?.finalWeightKg || 0), 0), 2);
  const reusedKg = round(batches.reduce((s, b) => s + (b.reusedKg || 0), 0), 2);
  const soldKg = round(batches.reduce((s, b) => s + (b.soldKg || 0), 0), 2);
  const co2 = estimateCo2(processedKg, settings);

  const openAlerts = alertsAll.filter((a) => a.status !== 'resolved').slice(0, 12).map((a) => serializeAlert(a, deviceNameMap.get(a.deviceId) || ''));

  // Last six months of recorded deposits and harvested output.
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = monthKey(d);
    months.push({
      key,
      label: d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
      depositedKg: round(deposits.filter((x) => monthKey(x.timestamp) === key).reduce((s, x) => s + x.weightKg, 0), 1),
      harvestedKg: round(
        batches
          .filter((b) => b.harvest?.harvestedAt && monthKey(b.harvest.harvestedAt) === key)
          .reduce((s, b) => s + b.harvest.finalWeightKg, 0),
        1
      ),
    });
  }

  res.json({
    society: { id: String(society._id), name: society.name, code: society.code, area: society.area, city: society.city, status: society.status, shareBackPercent: society.shareBackPercent, autoStirEnabled: isAutoStirEnabled(society) },
    autoStir: { enabled: isAutoStirEnabled(society) },
    kpis: {
      units: devices.length,
      unitsOnline,
      activeBatches: activeBatches.length,
      inventoryKg,
      openOrders: openOrders.length,
      salesThisMonth,
      deliveriesThisMonth: deliveredThisMonth.length,
    },
    units: unitCards,
    alerts: openAlerts,
    impact: {
      processedKg,
      producedKg,
      reusedKg,
      soldKg,
      reuseRecordsKg: round(reuse.reduce((s, r) => s + r.quantityKg, 0), 2),
      wasteDiverted: {
        kg: processedKg,
        isEstimate: true,
        reasons: [
          `Estimate: sum of recorded wet-waste deposits accepted into compost batches (${processedKg} kg). Not adjusted for contaminants, moisture loss or residue.`,
        ],
      },
      co2Avoided: co2,
    },
    monthly: months,
    batchSnapshot: {
      total: batches.length,
      harvested: batches.filter((b) => b.harvest).length,
      approved: batches.filter((b) => b.inspection?.result === 'approved').length,
      rejected: batches.filter((b) => b.inspection?.result === 'rejected').length,
    },
  });
}));

/* ============================= Unit monitor ============================= */

router.get('/units', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const settings = await getSettings();
  const devices = await Device.find({ societyId: society._id, active: true }).sort({ name: 1 }).lean();
  const out = [];
  for (const device of devices) {
    const latest = await latestForDevice(device.deviceId);
    const status = computeDeviceStatus(device, latest);
    const batch = await Batch.findOne({ societyId: society._id, deviceId: device.deviceId, harvest: null }).sort({ date: -1 }).lean();
    const stirInfo = getStirInfo(device, settings);
    out.push({
      deviceId: device.deviceId,
      name: device.name,
      location: device.location,
      simulation: device.simulation,
      firmware: device.firmware || '',
      emergencyStop: device.emergencyStop,
      lastSeenAt: device.lastSeenAt,
      lastHardwareReadingAt: await lastHardwareReadingForDevice(device.deviceId),
      status,
      latestReading: latest,
      stirInfo,
      currentBatch: batch ? { batchId: batch.batchId, stage: batch.stage, startingWeightKg: batch.startingWeightKg, date: batch.date } : null,
    });
  }
  res.json({ units: out, readOnly: true, autoStir: { enabled: isAutoStirEnabled(society) } });
}));

router.get('/units/:deviceId', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const settings = await getSettings();
  const device = await Device.findOne({ societyId: society._id, deviceId: String(req.params.deviceId), active: true }).lean();
  if (!device) throw new HttpError(404, 'Unit not found in your society');
  const latest = await latestForDevice(device.deviceId);
  const status = computeDeviceStatus(device, latest);
  const stirInfo = getStirInfo(device, settings);
  const lastHardwareReadingAt = await lastHardwareReadingForDevice(device.deviceId);
  const hours = clamp(Number(req.query.hours) || 24, 0.1, 24 * 60);
  const since = new Date(Date.now() - hours * 3600 * 1000);
  const rows = await SensorReading.find({ deviceId: device.deviceId, timestamp: { $gte: since } }).sort({ timestamp: 1 }).select('timestamp temperature moisture weightKg source demo batchId').lean();
  const stride = Math.max(1, Math.ceil(rows.length / 160));
  const readings = rows.filter((_, i) => i % stride === 0 || i === rows.length - 1);
  const batches = await Batch.find({ societyId: society._id, deviceId: device.deviceId }).sort({ date: -1 }).lean();
  const history = batches.map((b) => ({
    batchId: b.batchId,
    wasteType: b.wasteType,
    startingWeightKg: round(b.startingWeightKg, 2),
    date: b.date,
    source: b.source,
    stage: b.stage,
    currentStage: currentStage(b),
    peakTemperature: round(b.peakTemperature, 1),
    curingDays: round(curingDaysOf(b), 1),
    inspectionResult: b.inspection?.result || 'pending',
    harvest: b.harvest?.finalWeightKg != null ? { finalWeightKg: b.harvest.finalWeightKg, harvestedAt: b.harvest.harvestedAt } : null,
    stageHistory: [...(b.stageHistory || [])].sort((x, y) => new Date(x.at) - new Date(y.at)),
    events: [...(b.events || [])].sort((x, y) => new Date(y.at) - new Date(x.at)).slice(0, 40),
  }));
  res.json({
    readOnly: true,
    device: { deviceId: device.deviceId, name: device.name, location: device.location, simulation: device.simulation, firmware: device.firmware || '', emergencyStop: device.emergencyStop, lastSeenAt: device.lastSeenAt, lastHardwareReadingAt },
    lastHardwareReadingAt,
    status,
    latestReading: latest,
    autoStir: { enabled: isAutoStirEnabled(society) },
    thresholds: {
      tempHigh: settings.tempHigh,
      tempLow: settings.tempLow,
      moistureLow: settings.moistureLow,
      moistureHigh: settings.moistureHigh,
      moistureTarget: settings.moistureTarget,
    },
    stirInfo,
    readings,
    batches: history,
  });
}));

/* =============================== Residents ============================= */

function allocationUsed(listing) {
  if (['active', 'paused', 'pending_approval'].includes(listing.status)) return listing.quantityKg;
  return (listing.reservedKg || 0) + (listing.soldKg || 0);
}

router.get('/residents', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const households = await Household.find({ societyId: society._id }).sort({ code: 1 }).lean();
  const deposits = await Deposit.find({ societyId: society._id }).select('householdId weightKg status contaminationFlag batchId timestamp').lean();
  const harvested = await Batch.find({
    societyId: society._id,
    'harvest.finalWeightKg': { $gt: 0 },
    'inspection.result': 'approved',
  }).lean();
  const residentListings = await Listing.find({ societyId: society._id, sellerType: 'resident' }).lean();

  // Per-batch verified deposit totals for share-back.
  const batchDepositTotals = new Map();
  for (const d of deposits) {
    if (!['verified', 'flagged'].includes(d.status)) continue;
    if (!batchDepositTotals.has(d.batchId)) batchDepositTotals.set(d.batchId, []);
    batchDepositTotals.get(d.batchId).push(d);
  }
  const harvestedTotals = new Map();
  for (const b of harvested) {
    const rows = batchDepositTotals.get(b.batchId) || [];
    const total = rows.reduce((s, d) => s + d.weightKg, 0);
    const byHousehold = new Map();
    for (const row of rows) {
      const k = String(row.householdId);
      byHousehold.set(k, (byHousehold.get(k) || 0) + row.weightKg);
    }
    harvestedTotals.set(b.batchId, { total, byHousehold });
  }

  const rows = households.map((h) => {
    const own = deposits.filter((d) => String(d.householdId) === String(h._id));
    const verified = own.filter((d) => ['verified', 'flagged'].includes(d.status));
    const flagged = own.filter((d) => d.contaminationFlag || d.status === 'flagged');
    const score = verified.length ? Math.round(((verified.length - flagged.length) / verified.length) * 100) : 100;
    let allocationKg = 0;
    let usedKg = 0;
    const shareBatches = [];
    for (const b of harvested) {
      const totals = harvestedTotals.get(b.batchId);
      if (!totals) continue;
      const ownVerifiedKg = totals.byHousehold.get(String(h._id)) || 0;
      const alloc = computeShareBack(society, b, ownVerifiedKg, totals.total);
      const used = round(
        residentListings
          .filter((l) => String(l.sellerId) === String(h.userId) && l.batchId === b.batchId)
          .reduce((s, l) => s + allocationUsed(l), 0),
        2
      );
      allocationKg = round(allocationKg + alloc, 2);
      usedKg = round(usedKg + used, 2);
      if (alloc > 0) shareBatches.push({ batchId: b.batchId, allocationKg: alloc, usedKg: used, availableKg: Math.max(0, round(alloc - used, 2)) });
    }
    return {
      id: String(h._id),
      householdCode: h.code,
      residentName: h.residentName || '',
      phone: h.phone || '',
      active: h.active,
      hasLogin: Boolean(h.userId),
      userId: h.userId ? String(h.userId) : null,
      depositsCount: own.length,
      verifiedCount: verified.length,
      totalKg: round(own.reduce((s, d) => s + d.weightKg, 0), 2),
      flaggedCount: flagged.length,
      segregationScore: score,
      shareBack: { allocationKg, usedKg, availableKg: Math.max(0, round(allocationKg - usedKg, 2)), batches: shareBatches },
    };
  });

  const pending = await Listing.find({ societyId: society._id, status: 'pending_approval' }).sort({ createdAt: 1 }).lean();
  const pendingBatches = await Batch.find({ batchId: { $in: pending.map((l) => l.batchId) } }).lean();
  const batchMap = new Map(pendingBatches.map((b) => [b.batchId, b]));
  const pendingListings = pending.map((l) => ({
    id: String(l._id),
    title: l.title,
    description: l.description,
    batchId: l.batchId,
    quantityKg: l.quantityKg,
    pricePerKg: l.pricePerKg,
    sellerName: l.sellerName,
    sellerId: String(l.sellerId),
    intendedUse: l.intendedUse,
    qualitySummary: l.qualitySummary,
    passportToken: batchMap.get(l.batchId)?.passportToken || l.passportToken,
    createdAt: l.createdAt,
    photo: l.photos?.[0]?.dataUrl || '',
    status: l.status,
  }));

  res.json({
    society: {
      joinCode: society.code,
      shareBackPercent: society.shareBackPercent,
      shareBackEnabled: Number(society.shareBackPercent || 0) > 0,
      shareBackFormula: 'household allocation = (household verified kg ÷ batch verified kg) × society share-back % × final harvest weight',
    },
    residents: rows,
    pendingListings,
  });
}));

router.put('/shareback', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const percent = Number(req.body?.percent);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new HttpError(422, 'Share-back percentage must be between 0 and 100');
  const from = society.shareBackPercent;
  society.shareBackPercent = round(percent, 2);
  await society.save();
  await writeAudit({
    req,
    action: 'settings.shareback',
    targetType: 'Society',
    targetId: society._id,
    details: { from, to: society.shareBackPercent, note: society.shareBackPercent === 0 ? 'Share-back disabled' : 'Share-back enabled' },
  });
  res.json({ shareBackPercent: society.shareBackPercent, shareBackEnabled: society.shareBackPercent > 0 });
}));

function generateTempPassword() {
  return `Temp@${crypto.randomInt(100000, 999999)}`;
}

router.post('/residents', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const name = String(req.body?.name || '').trim();
  const phone = normalizePhone(req.body?.phone || '');
  if (name.length < 2) throw new HttpError(422, 'Resident name is required');
  if (!/^\+?\d{10,15}$/.test(phone)) throw new HttpError(422, 'Enter a valid 10–15 digit phone number');
  const exists = await User.findOne({ phone }).lean();
  if (exists) throw new HttpError(409, 'An account already exists for this phone number');
  const tempPassword = generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 10);
  const user = await User.create({ name, phone, passwordHash, role: 'resident', societyId: society._id });
  const seq = await nextSequence(`household:${society._id}`);
  const household = await Household.create({
    societyId: society._id,
    code: `HH-${String(seq).padStart(3, '0')}`,
    residentName: name,
    phone,
    userId: user._id,
    active: true,
  });
  await writeAudit({ req, action: 'household.create', targetType: 'Household', targetId: household._id, details: { householdCode: household.code } });
  res.status(201).json({
    household: { id: String(household._id), householdCode: household.code, residentName: household.residentName, phone: household.phone, active: true },
    temporaryPassword: tempPassword,
    note: 'Share this temporary password once. The resident should change it after signing in.',
  });
}));

router.post('/residents/:id/reset-access', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const household = await Household.findOne({ _id: req.params.id, societyId: society._id });
  if (!household) throw new HttpError(404, 'Household not found');
  if (!household.active) throw new HttpError(409, 'This household is inactive');
  const user = await User.findById(household.userId);
  if (!user) throw new HttpError(404, 'No linked login found for this household');
  const tempPassword = generateTempPassword();
  user.passwordHash = await bcrypt.hash(tempPassword, 10);
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.active = true;
  await user.save();
  await RefreshSession.deleteMany({ userId: user._id });
  await writeAudit({ req, action: 'resident.reset_access', targetType: 'Household', targetId: household._id, details: { householdCode: household.code } });
  res.json({ householdCode: household.code, temporaryPassword: tempPassword, note: 'All existing sessions were signed out. Share the temporary password once.' });
}));

router.delete('/residents/:id', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const household = await Household.findOne({ _id: req.params.id, societyId: society._id });
  if (!household) throw new HttpError(404, 'Household not found');
  if (!household.active) throw new HttpError(409, 'Household is already inactive');
  household.active = false;
  await household.save();
  if (household.userId) {
    const user = await User.findById(household.userId);
    if (user) {
      user.active = false;
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      await user.save();
      await RefreshSession.deleteMany({ userId: user._id });
    }
    // Remove open listings and return their unreserved stock to batch inventory.
    const listings = await Listing.find({ sellerId: household.userId, sellerType: 'resident', status: { $in: ['active', 'paused', 'pending_approval'] } });
    for (const listing of listings) {
      const release = Number(listing.availableKg || 0);
      if (release > 0) await Batch.updateOne({ societyId: society._id, batchId: listing.batchId }, { $inc: { unlistedKg: release } });
      listing.availableKg = 0;
      listing.status = 'removed';
      listing.removedReason = 'Resident household removed by Society Administrator';
      await listing.save();
    }
    await notifyUser({
      userId: household.userId,
      societyId: society._id,
      type: 'account',
      title: 'Household access removed',
      body: 'Your society administrator removed this household from deposits. Contact the society office for help.',
      link: '/login',
    });
  }
  await writeAudit({ req, action: 'household.remove', targetType: 'Household', targetId: household._id, details: { householdCode: household.code } });
  res.json({ ok: true, householdCode: household.code, message: 'Household and linked login deactivated. Historical deposit weights are kept under the pseudonymous household code.' });
}));

/* ========================= Store and inventory ========================= */

router.get('/inventory', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const settings = await getSettings();
  const batches = await Batch.find({ societyId: society._id, harvest: { $ne: null } }).sort({ 'harvest.harvestedAt': -1 });
  const out = [];
  for (const batch of batches) {
    const b = batch.toObject();
    const stats = await getDepositStats(b.societyId, b.batchId);
    const quality = computeQuality(b, { settings, contaminationRatio: stats.contaminationRatio });
    const intended = generateIntendedUse(b, settings);
    const buyerMatches = await buyerMatchesForBatch({ batch: b, settings });
    const bagsCount = await PackagedBag.countDocuments({ batchId: b.batchId });
    const listings = await Listing.find({ societyId: society._id, batchId: b.batchId }).select('status quantityKg availableKg reservedKg soldKg').lean();
    out.push({
      id: String(b._id),
      batchId: b.batchId,
      wasteType: b.wasteType,
      harvestedAt: b.harvest.harvestedAt,
      finalWeightKg: round(b.harvest.finalWeightKg, 2),
      finalMoisture: b.harvest.finalMoisture,
      curingDays: round(b.harvest.curingDaysAtHarvest, 1),
      peakTemperature: round(b.peakTemperature, 1),
      inspectionResult: b.inspection?.result || 'pending',
      listable: isBatchListable(b, settings),
      botsCount: bagsCount,
      bagsCount,
      totalPackedKg: round(b.totalPackedKg || 0, 2),
      unlistedKg: round(b.unlistedKg || 0, 2),
      reservedKg: round(b.reservedKg || 0, 2),
      soldKg: round(b.soldKg || 0, 2),
      reusedKg: round(b.reusedKg || 0, 2),
      onHandKg: round(Math.max(0, (b.totalPackedKg || 0) - (b.soldKg || 0) - (b.reusedKg || 0)), 2),
      intendedUse: intended.generated ? intended.label : '',
      qualitySummary: quality.qualitySummary,
      maturityLabel: quality.maturityLabel,
      qualityScore: quality.score,
      priceSuggestion: quality.priceSuggestion,
      buyerMatches,
      labReport: serializeLabReport(b.labReport),
      passportToken: b.passportToken,
      seededDemo: Boolean(b.seededDemo),
      activeListings: listings.filter((l) => ['active', 'pending_approval', 'paused'].includes(l.status)).length,
    });
  }
  res.json({
    batches: out,
    totals: {
      onHandKg: round(out.reduce((s, b) => s + b.onHandKg, 0), 2),
      unlistedKg: round(out.reduce((s, b) => s + b.unlistedKg, 0), 2),
      reservedKg: round(out.reduce((s, b) => s + b.reservedKg, 0), 2),
      soldKg: round(out.reduce((s, b) => s + b.soldKg, 0), 2),
      reusedKg: round(out.reduce((s, b) => s + b.reusedKg, 0), 2),
    },
  });
}));

router.get('/inventory/:batchId/buyer-matches', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const settings = await getSettings();
  const batch = await Batch.findOne({ societyId: society._id, batchId: String(req.params.batchId) });
  if (!batch) throw new HttpError(404, 'Batch not found in your society');
  res.json({ matches: await buyerMatchesForBatch({ batch, settings }) });
}));

router.get('/inventory/:batchId/lab-report/file', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const batch = await Batch.findOne({ societyId: society._id, batchId: String(req.params.batchId) }).lean();
  if (!batch) throw new HttpError(404, 'Batch not found in your society');
  const file = batch.labReport?.file;
  const filePath = labReportFilePath(file);
  if (!filePath) throw new HttpError(404, 'No lab report file is attached to this batch');
  try {
    await fs.access(filePath);
  } catch {
    throw new HttpError(404, 'Lab report file is missing from storage');
  }
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${String(file.originalName || 'lab-report').replace(/"/g, '')}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(filePath);
}));

router.get('/reviews', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const societyListings = await Listing.find({ societyId: society._id, sellerType: 'society' }).select('_id title batchId').lean();
  const listingMap = new Map(societyListings.map((l) => [String(l._id), l]));
  const reviews = await Review.find({ listingId: { $in: societyListings.map((l) => l._id) } }).sort({ createdAt: -1 }).limit(150).lean();
  const orders = await Order.find({ _id: { $in: reviews.map((r) => r.orderId) } }).select('orderNo').lean();
  const orderMap = new Map(orders.map((o) => [String(o._id), o.orderNo]));
  res.json({
    reviews: reviews.map((r) => {
      const l = listingMap.get(String(r.listingId));
      return {
        id: String(r._id),
        rating: r.rating,
        comment: r.comment || '',
        createdAt: r.createdAt,
        hidden: r.hidden,
        hiddenReason: r.hiddenReason || '',
        listingTitle: l?.title || 'Listing',
        batchId: l?.batchId || r.batchId,
        orderNo: orderMap.get(String(r.orderId)) || '',
        buyerDisplay: 'Verified buyer',
        seededDemo: Boolean(r.seededDemo),
      };
    }),
    averageRating: reviews.filter((r) => !r.hidden).length
      ? round(reviews.filter((r) => !r.hidden).reduce((s, r) => s + r.rating, 0) / reviews.filter((r) => !r.hidden).length, 1)
      : 0,
  });
}));

router.get('/reuse', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const records = await ReuseRecord.find({ societyId: society._id }).sort({ createdAt: -1 }).lean();
  res.json({
    records: records.map((r) => ({
      id: String(r._id),
      batchId: r.batchId,
      quantityKg: r.quantityKg,
      purpose: r.purpose,
      note: r.note || '',
      recordedByName: r.recordedByName || '',
      createdAt: r.createdAt,
    })),
    totalKg: round(records.reduce((s, r) => s + r.quantityKg, 0), 2),
  });
}));

router.post('/reuse', asyncHandler(async (req, res) => {
  const society = await getSociety(req);
  const batchId = String(req.body?.batchId || '');
  const quantityKg = round(Number(req.body?.quantityKg), 2);
  const purpose = String(req.body?.purpose || '');
  const note = String(req.body?.note || '').trim().slice(0, 300);
  if (!batchId) throw new HttpError(422, 'Choose a batch');
  if (!['society_garden', 'residents', 'other'].includes(purpose)) throw new HttpError(422, 'Choose a reuse purpose');
  if (!Number.isFinite(quantityKg) || quantityKg <= 0) throw new HttpError(422, 'Quantity must be greater than 0');
  const batch = await Batch.findOne({ societyId: society._id, batchId });
  if (!batch) throw new HttpError(404, 'Batch not found in your society');
  const settings = await getSettings();
  if (!isBatchListable(batch.toObject(), settings)) throw new HttpError(409, 'Only harvested, operator-approved batches can be reused');
  if (quantityKg > (batch.unlistedKg || 0) + 0.0001) {
    throw new HttpError(409, `Only ${round(batch.unlistedKg, 2)} kg of unlisted stock is available for reuse`);
  }
  const updated = await Batch.findOneAndUpdate(
    { _id: batch._id, unlistedKg: { $gte: quantityKg } },
    { $inc: { unlistedKg: -quantityKg, reusedKg: quantityKg } },
    { new: true }
  );
  if (!updated) throw new HttpError(409, 'Not enough unlisted stock for this reuse entry');
  const record = await ReuseRecord.create({
    societyId: society._id,
    batchId,
    quantityKg,
    purpose,
    note,
    recordedBy: req.user._id,
    recordedByName: req.user.name,
  });
  await Batch.updateOne(
    { _id: batch._id },
    { $push: { events: { type: 'reuse', title: `Internal reuse: ${quantityKg} kg (${purpose.replace('_', ' ')})`, at: new Date(), by: req.user._id, byName: req.user.name, data: { quantityKg, purpose, note } } } }
  );
  await writeAudit({ req, action: 'reuse.record', targetType: 'Batch', targetId: batch._id, details: { batchId, quantityKg, purpose } });
  res.status(201).json({
    record: { id: String(record._id), batchId, quantityKg, purpose, note, recordedByName: req.user.name, createdAt: record.createdAt },
  });
}));

export default router;
