import express from 'express';
import fs from 'node:fs/promises';
import QRCode from 'qrcode';
import {
  Alert,
  Batch,
  Deposit,
  Device,
  Household,
  PackagedBag,
  SensorReading,
  Society,
  User,
} from '../models.js';
import { config } from '../config.js';
import { authRequired, randomToken, requireRole } from '../middleware.js';
import { HttpError, asyncHandler, clamp, isValidId, round } from '../utils.js';
import {
  getSettings,
  getStirInfo,
  isAutoStirEnabled,
  nextDayCounters,
  nextSequence,
  notifyRole,
  notifyUser,
  writeAudit,
} from '../services/core.js';
import {
  STAGE_ORDER,
  computeMaturity,
  computeOutputPrediction,
  computeQuality,
  curingDaysOf,
  currentStage,
  generateIntendedUse,
  getDepositStats,
  isBatchListable,
} from '../services/estimates.js';
import {
  buildDeviceSnapshot,
  createAlertIfNew,
  ensureStirringAlert,
  processReading,
  recommendedSprayLitres,
} from '../services/operations.js';
import { performStir, stirBlockReason } from '../services/stirring.js';
import { buyerMatchesForBatch } from '../services/marketplace.js';
import {
  deleteLabReportFile,
  labReportFilePath,
  parseLabReportInput,
  saveLabReportFile,
  serializeLabReport,
} from '../services/labReports.js';

const router = express.Router();
router.use(authRequired, requireRole('operator'));

/* ============================== Helpers ================================ */

async function scopedDevice(req, deviceId) {
  const device = await Device.findOne({ societyId: req.user.societyId, deviceId: String(deviceId) });
  if (!device) throw new HttpError(404, 'Unit not found in your society');
  return device;
}

async function deviceBatch(device) {
  return Batch.findOne({ societyId: device.societyId, deviceId: device.deviceId, harvest: null }).sort({ date: -1 });
}

function serializeAlert(a) {
  return {
    id: String(a._id),
    deviceId: a.deviceId,
    batchCode: a.batchCode || '',
    type: a.type,
    severity: a.severity,
    title: a.title,
    message: a.message,
    data: a.data || {},
    status: a.status,
    createdAt: a.createdAt,
    acknowledgedAt: a.acknowledgedAt,
    acknowledgedByName: a.acknowledgedByName || '',
    resolvedAt: a.resolvedAt,
    resolvedByName: a.resolvedByName || '',
  };
}

function serializeDeposit(d, householdMap) {
  const h = householdMap.get(String(d.householdId));
  return {
    id: String(d._id),
    householdCode: h?.code || 'HH-???',
    householdActive: h?.active ?? false,
    weightKg: d.weightKg,
    batchId: d.batchId,
    date: d.timestamp,
    status: d.status,
    contaminationFlag: d.contaminationFlag,
    reason: d.reason || '',
    removedItems: d.removedItems || [],
    source: d.source,
    verifiedByName: d.verifiedByName || '',
    verifiedAt: d.verifiedAt,
    deviceId: d.deviceId,
    seededDemo: Boolean(d.seededDemo),
  };
}

async function buildBatchDetail(batch, settings) {
  const b = batch.toObject ? batch.toObject() : batch;
  const stats = await getDepositStats(b.societyId, b.batchId);
  const latest = await SensorReading.findOne({ batchId: b.batchId }).sort({ timestamp: -1 }).lean();
  const maturity = computeMaturity(b, { settings, latestReading: latest, contaminationRatio: stats.contaminationRatio });
  const output = computeOutputPrediction(b, { settings, contaminationRatio: stats.contaminationRatio });
  const quality = computeQuality(b, { settings, contaminationRatio: stats.contaminationRatio });
  const intended = generateIntendedUse(b, settings);
  const bags = await PackagedBag.find({ batchId: b.batchId }).sort({ bagCode: 1 }).lean();
  const packedKg = round(bags.reduce((s, g) => s + g.weightKg, 0), 2);
  const unpackedKg = b.harvest ? Math.max(0, round(b.harvest.finalWeightKg - packedKg, 2)) : 0;

  // Contributing households with verified deposit totals.
  const depRows = await Deposit.find({ societyId: b.societyId, batchId: b.batchId, status: { $in: ['verified', 'flagged'] } })
    .select('householdId weightKg contaminationFlag')
    .lean();
  const householdTotals = new Map();
  for (const row of depRows) {
    const key = String(row.householdId);
    if (!householdTotals.has(key)) householdTotals.set(key, { householdId: key, weightKg: 0, deposits: 0, flagged: 0 });
    const t = householdTotals.get(key);
    t.weightKg = round(t.weightKg + row.weightKg, 2);
    t.deposits += 1;
    if (row.contaminationFlag) t.flagged += 1;
  }
  const households = await Household.find({ _id: { $in: [...householdTotals.keys()] } }).select('code').lean();
  const codeMap = new Map(households.map((h) => [String(h._id), h.code]));
  const contributors = [...householdTotals.values()]
    .map((t) => ({
      householdId: t.householdId,
      householdCode: codeMap.get(t.householdId) || 'HH-???',
      weightKg: round(t.weightKg, 2),
      deposits: t.deposits,
      flagged: t.flagged,
      sharePercent: b.startingWeightKg > 0 ? round((t.weightKg / b.startingWeightKg) * 100, 1) : 0,
    }))
    .sort((a, b2) => b2.weightKg - a.weightKg);
  const pendingDeposits = await Deposit.countDocuments({ societyId: b.societyId, batchId: b.batchId, status: 'pending' });

  const nextStage = b.stage === 'Active' ? 'Curing' : b.stage === 'Curing' ? 'Ready for Harvest' : null;
  const canInspect = b.stage === 'Ready for Harvest' && !b.harvest;
  const canHarvest = canInspect && b.inspection?.result === 'approved';
  const canPack = Boolean(b.harvest && b.inspection?.result === 'approved');
  const stage = currentStage(b);

  return {
    id: String(b._id),
    batchId: b.batchId,
    seededDemo: Boolean(b.seededDemo),
    societyId: String(b.societyId),
    deviceId: b.deviceId,
    wasteType: b.wasteType,
    startingWeightKg: round(b.startingWeightKg, 2),
    date: b.date,
    source: b.source,
    stage: b.stage,
    currentStage: stage,
    stageHistory: [...(b.stageHistory || [])].sort((x, y) => new Date(x.at) - new Date(y.at)),
    curingStartedAt: b.curingStartedAt,
    readyAt: b.readyAt,
    readyForHarvestAt: b.readyAt,
    peakTemperature: round(b.peakTemperature, 1),
    dryMaterialAddedKg: round(b.dryMaterialAddedKg || 0, 2),
    curingDays: round(curingDaysOf(b), 1),
    events: [...(b.events || [])].sort((x, y) => new Date(y.at) - new Date(x.at)),
    corrections: [...(b.corrections || [])].sort((x, y) => new Date(y.at) - new Date(x.at)),
    inspection: {
      result: b.inspection?.result || 'pending',
      checklist: b.inspection?.checklist || {},
      notes: b.inspection?.notes || '',
      inspectedAt: b.inspection?.inspectedAt || null,
      byName: b.inspection?.byName || '',
    },
    harvest: b.harvest?.finalWeightKg != null ? {
      finalWeightKg: round(b.harvest.finalWeightKg, 2),
      harvestedAt: b.harvest.harvestedAt,
      finalMoisture: b.harvest.finalMoisture,
      curingDaysAtHarvest: round(b.harvest.curingDaysAtHarvest, 1),
      peakTemperatureAtHarvest: round(b.harvest.peakTemperatureAtHarvest, 1),
      byName: b.harvest.byName || '',
    } : null,
    inventory: {
      totalPackedKg: round(b.totalPackedKg || 0, 2),
      unlistedKg: round(b.unlistedKg || 0, 2),
      reservedKg: round(b.reservedKg || 0, 2),
      soldKg: round(b.soldKg || 0, 2),
      reusedKg: round(b.reusedKg || 0, 2),
      packedKg,
      unpackedKg,
    },
    bags: bags.map((g) => ({
      id: String(g._id),
      bagCode: g.bagCode,
      weightKg: g.weightKg,
      packedAt: g.packedAt,
      intendedUse: g.intendedUse,
      passportPath: `/passport/${g.qrToken}`,
    })),
    contributors,
    pendingDeposits,
    depositStats: stats,
    estimates: { maturity, output },
    quality: { score: quality.score, summary: quality.qualitySummary, maturityLabel: quality.maturityLabel, priceSuggestion: quality.priceSuggestion },
    intendedUse: intended,
    labReport: serializeLabReport(b.labReport),
    listable: isBatchListable(b, settings),
    latestReading: latest ? { temperature: latest.temperature, moisture: latest.moisture, weightKg: latest.weightKg, timestamp: latest.timestamp, source: latest.source, demo: latest.demo } : null,
    actions: { nextStage, canAdvance: Boolean(nextStage) && !b.harvest, canInspect, canHarvest, canPack, canPackKg: unpackedKg },
    seededDemo: Boolean(b.seededDemo),
  };
}

async function buildDashboard(req, device) {
  const settings = await getSettings();
  const batch = await deviceBatch(device);
  const latest = await SensorReading.findOne({ deviceId: device.deviceId }).sort({ timestamp: -1 }).lean();
  const lastHardware = await SensorReading.findOne({ deviceId: device.deviceId, source: 'hardware', demo: { $ne: true } })
    .sort({ timestamp: -1 })
    .select('timestamp')
    .lean();
  const snapshot = await buildDeviceSnapshot({ device, batch, settings, latest });
  const society = await Society.findById(device.societyId).select('autoStirEnabled').lean();
  if (batch) await ensureStirringAlert(device, batch, settings);

  const alerts = await Alert.find({
    societyId: device.societyId,
    deviceId: device.deviceId,
    status: { $in: ['open', 'acknowledged'] },
  }).sort({ createdAt: -1 }).lean();

  const stats = batch ? await getDepositStats(device.societyId, batch.batchId) : null;
  const batchObj = batch?.toObject ? batch.toObject() : batch;
  const estimates = batch
    ? {
        maturity: computeMaturity(batchObj, { settings, latestReading: snapshot.reading, contaminationRatio: stats.contaminationRatio }),
        output: computeOutputPrediction(batchObj, { settings, contaminationRatio: stats.contaminationRatio }),
      }
    : null;

  const pendingDeposits = await Deposit.countDocuments({ societyId: device.societyId, status: 'pending' });
  const tasks = [];
  if (device.emergencyStop) {
    tasks.push({ id: 'estop', title: 'Inspect unit and reset emergency stop', detail: 'All actuator commands are currently blocked.', link: '/app/controls', priority: 'danger' });
  }
  if (pendingDeposits > 0) {
    tasks.push({ id: 'deposits', title: `Verify ${pendingDeposits} pending deposit${pendingDeposits > 1 ? 's' : ''}`, detail: 'Confirm weight or flag contamination with a reason.', link: '/app/deposits', priority: 'normal' });
  }
  if (alerts.length > 0) {
    tasks.push({ id: 'alerts', title: `Acknowledge and resolve ${alerts.length} alert${alerts.length > 1 ? 's' : ''}`, detail: 'Open alerts are listed below.', link: '#alerts', priority: 'high' });
  }
  if (batch && !batch.harvest) {
    if (batch.stage === 'Ready for Harvest') {
      if (batch.inspection?.result !== 'approved') {
        tasks.push({ id: 'inspect', title: `Inspect batch ${batch.batchId}`, detail: 'Complete the checklist and approve or reject before harvest.', link: `/app/batches?batch=${encodeURIComponent(batch.batchId)}`, priority: 'high' });
      } else if (!batch.harvest) {
        tasks.push({ id: 'harvest', title: `Harvest approved batch ${batch.batchId}`, detail: 'Weigh the harvested compost and record the measured final weight.', link: `/app/batches?batch=${encodeURIComponent(batch.batchId)}`, priority: 'high' });
      }
    } else if (batch.stage === 'Active' && latest) {
      if (latest.moisture < settings.moistureLow) {
        tasks.push({ id: 'dry', title: 'Correct low moisture', detail: `Moisture ${round(latest.moisture, 1)}% is below ${settings.moistureLow}%.`, link: '/app/controls', priority: 'high' });
      } else if (latest.moisture > settings.moistureHigh) {
        tasks.push({ id: 'wet', title: 'Add dry material for high moisture', detail: `Moisture ${round(latest.moisture, 1)}% is above ${settings.moistureHigh}%.`, link: '/app/controls', priority: 'high' });
      }
    }
    if (snapshot.stirInfo.due && batch.stage !== 'Ready for Harvest') {
      tasks.push({ id: 'stir', title: 'Stir the batch', detail: `Stirring interval of ${settings.stirIntervalHours} h has elapsed.`, link: '/app/controls', priority: 'normal' });
    }
  }
  if (!batch) {
    tasks.push({ id: 'start', title: 'Start a new batch', detail: 'This unit has no open batch.', link: '/app/batches', priority: 'normal' });
  }

  return {
    device: {
      deviceId: device.deviceId,
      name: device.name,
      location: device.location,
      simulation: device.simulation,
      emergencyStop: device.emergencyStop,
      emergencyStopAt: device.emergencyStopAt,
      lastSeenAt: device.lastSeenAt,
      lastHardwareReadingAt: lastHardware?.timestamp || null,
      firmware: device.firmware || '',
      lastStirAt: device.lastStirAt,
    },
    latestReading: snapshot.reading,
    status: snapshot.status,
    batch: batch
      ? {
          batchId: batch.batchId,
          wasteType: batch.wasteType,
          startingWeightKg: round(batch.startingWeightKg, 2),
          dryMaterialAddedKg: round(batch.dryMaterialAddedKg || 0, 2),
          stage: batch.stage,
          currentStage: currentStage(batchObj),
          inspectionResult: batch.inspection?.result || 'pending',
          harvest: batch.harvest?.finalWeightKg != null ? { finalWeightKg: batch.harvest.finalWeightKg } : null,
          date: batch.date,
          curingDays: round(curingDaysOf(batchObj), 1),
        }
      : null,
    estimates,
    recommendation: snapshot.recommendation,
    stirInfo: snapshot.stirInfo,
    autoStir: {
      enabled: isAutoStirEnabled(society),
      scope: 'society',
      nextStirAt: snapshot.stirInfo.nextStirAt,
      due: snapshot.stirInfo.due,
      blockedReason: batch ? stirBlockReason({ device, batch, settings, latest }) : null,
    },
    counters: snapshot.counters,
    alerts: alerts.map(serializeAlert),
    tasks,
    settings,
    serverTime: new Date(),
  };
}

/* =============================== Devices =============================== */

router.get('/devices', asyncHandler(async (req, res) => {
  const devices = await Device.find({ societyId: req.user.societyId, active: true }).sort({ name: 1 });
  const out = [];
  for (const device of devices) {
    const batch = await deviceBatch(device);
    const latest = await SensorReading.findOne({ deviceId: device.deviceId }).sort({ timestamp: -1 }).lean();
    const settings = await getSettings();
    const snapshot = await buildDeviceSnapshot({ device, batch, settings, latest });
    out.push({
      deviceId: device.deviceId,
      name: device.name,
      location: device.location,
      simulation: device.simulation,
      emergencyStop: device.emergencyStop,
      status: snapshot.status,
      lastSeenAt: device.lastSeenAt,
      latestReading: snapshot.reading,
      batch: batch ? { batchId: batch.batchId, stage: batch.stage, startingWeightKg: batch.startingWeightKg, inspectionResult: batch.inspection?.result || 'pending', harvest: batch.harvest?.finalWeightKg != null } : null,
    });
  }
  res.json({ devices: out });
}));

router.get('/devices/:deviceId/dashboard', asyncHandler(async (req, res) => {
  const device = await scopedDevice(req, req.params.deviceId);
  res.json(await buildDashboard(req, device));
}));

router.get('/devices/:deviceId/readings', asyncHandler(async (req, res) => {
  const device = await scopedDevice(req, req.params.deviceId);
  const hours = clamp(Number(req.query.hours) || 24, 0.1, 24 * 60);
  const limit = clamp(Number(req.query.limit) || 120, 10, 400);
  const since = new Date(Date.now() - hours * 3600 * 1000);
  const batchId = req.query.batchId ? String(req.query.batchId) : null;
  const query = { deviceId: device.deviceId, societyId: req.user.societyId, timestamp: { $gte: since } };
  if (batchId) query.batchId = batchId;
  const rows = await SensorReading.find(query).sort({ timestamp: 1 }).select('timestamp temperature moisture weightKg source demo fault batchId').lean();
  const stride = Math.max(1, Math.ceil(rows.length / limit));
  const readings = rows.filter((_, i) => i % stride === 0 || i === rows.length - 1);
  res.json({ deviceId: device.deviceId, hours, total: rows.length, readings });
}));

/* ============================== Deposits =============================== */

async function householdMapForSociety(societyId) {
  const homes = await Household.find({ societyId }).select('code active').lean();
  return new Map(homes.map((h) => [String(h._id), h]));
}

router.get('/deposits', asyncHandler(async (req, res) => {
  const homes = await householdMapForSociety(req.user.societyId);
  if (req.query.status) {
    const list = await Deposit.find({ societyId: req.user.societyId, status: String(req.query.status) }).sort({ timestamp: -1 }).limit(200).lean();
    return res.json({ pending: [], recent: list.map((d) => serializeDeposit(d, homes)) });
  }
  const pending = await Deposit.find({ societyId: req.user.societyId, status: 'pending' }).sort({ timestamp: -1 }).lean();
  const recent = await Deposit.find({ societyId: req.user.societyId, status: { $in: ['verified', 'flagged'] } }).sort({ timestamp: -1 }).limit(40).lean();
  res.json({ pending: pending.map((d) => serializeDeposit(d, homes)), recent: recent.map((d) => serializeDeposit(d, homes)) });
}));

router.post('/deposits/:id/verify', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Deposit not found');
  const dep = await Deposit.findOne({ _id: req.params.id, societyId: req.user.societyId });
  if (!dep) throw new HttpError(404, 'Deposit not found');
  if (dep.status !== 'pending') throw new HttpError(409, 'Only pending deposits can be verified');
  dep.status = 'verified';
  dep.verifiedBy = req.user._id;
  dep.verifiedByName = req.user.name;
  dep.verifiedAt = new Date();
  await dep.save();
  await Batch.updateOne(
    { societyId: dep.societyId, batchId: dep.batchId },
    { $push: { events: { type: 'deposit_verified', title: `Deposit verified: ${dep.weightKg} kg`, at: new Date(), by: req.user._id, byName: req.user.name, data: { weightKg: dep.weightKg } } } }
  );
  const household = await Household.findById(dep.householdId).lean();
  await writeAudit({ req, action: 'deposit.verify', targetType: 'Deposit', targetId: dep._id, details: { batchId: dep.batchId, weightKg: dep.weightKg } });
  if (household?.userId) {
    await notifyUser({
      userId: household.userId,
      societyId: dep.societyId,
      type: 'deposit',
      title: `Deposit verified: ${dep.weightKg} kg`,
      body: `Recorded in batch ${dep.batchId}.`,
      link: '/app/deposits',
    });
  }
  res.json({ deposit: serializeDeposit(dep.toObject(), await householdMapForSociety(req.user.societyId)) });
}));

const ALLOWED_REMOVED = ['plastic', 'glass', 'metal', 'other'];

router.post('/deposits/:id/flag', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Deposit not found');
  const dep = await Deposit.findOne({ _id: req.params.id, societyId: req.user.societyId });
  if (!dep) throw new HttpError(404, 'Deposit not found');
  if (!['pending', 'verified'].includes(dep.status)) throw new HttpError(409, 'This deposit has already been flagged');
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 3) throw new HttpError(422, 'Give a short reason for the contamination flag');
  const items = Array.isArray(req.body?.removedItems) ? [...new Set(req.body.removedItems)].filter((i) => ALLOWED_REMOVED.includes(i)) : [];
  if (!items.length && !reason) throw new HttpError(422, 'Select removed items or give a reason');
  dep.status = 'flagged';
  dep.contaminationFlag = true;
  dep.reason = reason.slice(0, 300);
  dep.removedItems = items;
  dep.verifiedBy = req.user._id;
  dep.verifiedByName = req.user.name;
  dep.verifiedAt = new Date();
  await dep.save();
  await Batch.updateOne(
    { societyId: dep.societyId, batchId: dep.batchId },
    { $push: { events: { type: 'deposit_flagged', title: `Deposit flagged: ${dep.weightKg} kg`, at: new Date(), by: req.user._id, byName: req.user.name, data: { reason: dep.reason, removedItems: dep.removedItems } } } }
  );
  const household = await Household.findById(dep.householdId).lean();
  await writeAudit({ req, action: 'deposit.flag', targetType: 'Deposit', targetId: dep._id, details: { batchId: dep.batchId, weightKg: dep.weightKg, removedItems: dep.removedItems, reason: dep.reason } });
  if (household?.userId) {
    await notifyUser({
      userId: household.userId,
      societyId: dep.societyId,
      type: 'deposit',
      title: 'Contamination flag on a deposit',
      body: `${dep.weightKg} kg deposit in batch ${dep.batchId} was flagged: ${dep.reason}`,
      link: '/app/deposits',
    });
  }
  res.json({ deposit: serializeDeposit(dep.toObject(), await householdMapForSociety(req.user.societyId)) });
}));

/* =============================== Batches =============================== */

router.get('/batches', asyncHandler(async (req, res) => {
  const settings = await getSettings();
  const batches = await Batch.find({ societyId: req.user.societyId }).sort({ date: -1 });
  const out = [];
  for (const batch of batches) {
    const b = batch.toObject();
    out.push({
      id: String(b._id),
      batchId: b.batchId,
      deviceId: b.deviceId,
      wasteType: b.wasteType,
      startingWeightKg: round(b.startingWeightKg, 2),
      date: b.date,
      source: b.source,
      stage: b.stage,
      currentStage: currentStage(b),
      curingDays: round(curingDaysOf(b), 1),
      peakTemperature: round(b.peakTemperature, 1),
      inspectionResult: b.inspection?.result || 'pending',
      harvest: b.harvest?.finalWeightKg != null ? { finalWeightKg: round(b.harvest.finalWeightKg, 2), harvestedAt: b.harvest.harvestedAt } : null,
      listable: isBatchListable(b, settings),
      totalPackedKg: round(b.totalPackedKg || 0, 2),
      eventCount: (b.events || []).length,
      seededDemo: Boolean(b.seededDemo),
    });
  }
  res.json({ batches: out });
}));

router.get('/batches/:batchId', asyncHandler(async (req, res) => {
  const settings = await getSettings();
  const batch = await Batch.findOne({ societyId: req.user.societyId, batchId: String(req.params.batchId) }).lean();
  if (!batch) throw new HttpError(404, 'Batch not found in your society');
  res.json({ batch: await buildBatchDetail(batch, settings) });
}));

router.get('/batches/:batchId/buyer-matches', asyncHandler(async (req, res) => {
  const settings = await getSettings();
  const batch = await Batch.findOne({ societyId: req.user.societyId, batchId: String(req.params.batchId) });
  if (!batch) throw new HttpError(404, 'Batch not found in your society');
  res.json({ matches: await buyerMatchesForBatch({ batch, settings }) });
}));

/* ------------------------------ Lab report ------------------------------ */

router.put('/batches/:batchId/lab-report', asyncHandler(async (req, res) => {
  const batch = await Batch.findOne({ societyId: req.user.societyId, batchId: String(req.params.batchId) });
  if (!batch) throw new HttpError(404, 'Batch not found in your society');
  if (!batch.harvest) throw new HttpError(409, 'A lab report can be attached once the batch is harvested');
  const input = parseLabReportInput(req.body);
  const oldFile = batch.labReport?.file ? batch.labReport.file.toObject?.() || batch.labReport.file : null;
  const savedFile = await saveLabReportFile(input.file);
  const now = new Date();
  try {
    batch.labReport = {
      labName: input.labName,
      reportNumber: input.reportNumber,
      reportedAt: input.reportedAt,
      sampleDate: input.sampleDate,
      summary: input.summary,
      parameters: input.parameters,
      file: savedFile,
      uploadedBy: req.user._id,
      uploadedByName: req.user.name,
      uploadedAt: now,
    };
    batch.events.push({
      type: 'lab_report',
      title: `Lab report attached: ${input.reportNumber} (${input.labName})`,
      at: now,
      by: req.user._id,
      byName: req.user.name,
      data: { labName: input.labName, reportNumber: input.reportNumber, reportedAt: input.reportedAt },
    });
    await batch.save();
  } catch (err) {
    await deleteLabReportFile(savedFile).catch(() => {});
    throw err;
  }
  if (oldFile) await deleteLabReportFile(oldFile).catch(() => {});
  await writeAudit({
    req,
    action: 'batch.lab_report_attach',
    targetType: 'Batch',
    targetId: batch._id,
    details: {
      batchId: batch.batchId,
      labName: input.labName,
      reportNumber: input.reportNumber,
      fileName: savedFile.originalName,
      sizeBytes: savedFile.sizeBytes,
    },
  });
  res.json({ batch: await buildBatchDetail(batch, await getSettings()) });
}));

router.delete('/batches/:batchId/lab-report', asyncHandler(async (req, res) => {
  const batch = await Batch.findOne({ societyId: req.user.societyId, batchId: String(req.params.batchId) });
  if (!batch) throw new HttpError(404, 'Batch not found in your society');
  if (!batch.labReport) throw new HttpError(404, 'No lab report is attached to this batch');
  const removed = batch.labReport.toObject ? batch.labReport.toObject() : batch.labReport;
  const now = new Date();
  batch.labReport = null;
  batch.events.push({
    type: 'lab_report_removed',
    title: `Lab report removed: ${removed.reportNumber} (${removed.labName})`,
    at: now,
    by: req.user._id,
    byName: req.user.name,
    data: { labName: removed.labName, reportNumber: removed.reportNumber },
  });
  await batch.save();
  if (removed.file) await deleteLabReportFile(removed.file).catch(() => {});
  await writeAudit({
    req,
    action: 'batch.lab_report_remove',
    targetType: 'Batch',
    targetId: batch._id,
    details: { batchId: batch.batchId, labName: removed.labName, reportNumber: removed.reportNumber },
  });
  res.json({ batch: await buildBatchDetail(batch, await getSettings()) });
}));

router.get('/batches/:batchId/lab-report/file', asyncHandler(async (req, res) => {
  const batch = await Batch.findOne({ societyId: req.user.societyId, batchId: String(req.params.batchId) }).lean();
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

router.post('/batches', asyncHandler(async (req, res) => {
  const deviceId = String(req.body?.deviceId || '');
  const device = await scopedDevice(req, deviceId);
  const existing = await deviceBatch(device);
  if (existing) throw new HttpError(409, `Unit ${device.deviceId} already has an open batch (${existing.batchId}). Finish or harvest it first.`);
  const wasteType = String(req.body?.wasteType || '').trim();
  if (wasteType.length < 3) throw new HttpError(422, 'Waste type is required');
  const source = String(req.body?.source || `${device.name} wet-waste bin`).trim().slice(0, 160);
  const year = new Date().getFullYear();
  const seq = await nextSequence(`batch:${year}`);
  const batchId = `B-${year}-${String(seq).padStart(3, '0')}`;
  const now = new Date();
  const passportToken = randomToken(24);
  const batch = await Batch.create({
    batchId,
    societyId: req.user.societyId,
    deviceId: device.deviceId,
    wasteType,
    startingWeightKg: 0,
    date: now,
    source,
    stage: 'Active',
    stageHistory: [{ stage: 'Active', at: now, by: req.user._id, byName: req.user.name }],
    events: [{ type: 'batch_created', title: `Batch ${batchId} started`, at: now, by: req.user._id, byName: req.user.name, data: { wasteType, source, deviceId: device.deviceId } }],
    passportToken,
  });
  device.lastStirAt = now;
  device.simState = { temp: 47.5, moisture: 50, boundBatchId: batch._id };
  device.counters = { date: '', stirCount: 0, sprayLitres: 0 };
  await device.save();
  await writeAudit({ req, action: 'batch.create', targetType: 'Batch', targetId: batch._id, details: { batchId, deviceId: device.deviceId, wasteType } });
  res.status(201).json({ batch: await buildBatchDetail(batch, await getSettings()) });
}));

router.post('/batches/:batchId/stage', asyncHandler(async (req, res) => {
  const batch = await Batch.findOne({ societyId: req.user.societyId, batchId: String(req.params.batchId) });
  if (!batch) throw new HttpError(404, 'Batch not found');
  if (batch.harvest) throw new HttpError(409, 'Harvested batches cannot change stage');
  const target = String(req.body?.stage || '');
  const expected = batch.stage === 'Active' ? 'Curing' : batch.stage === 'Curing' ? 'Ready for Harvest' : null;
  if (!expected) throw new HttpError(409, 'Batch is already at Ready for Harvest');
  if (target !== expected) throw new HttpError(422, `The next stage must be "${expected}"`);
  const now = new Date();
  batch.stage = target;
  if (target === 'Curing') batch.curingStartedAt = now;
  if (target === 'Ready for Harvest') batch.readyAt = now;
  batch.stageHistory.push({ stage: target, at: now, by: req.user._id, byName: req.user.name });
  batch.events.push({ type: 'stage_change', title: `Stage changed to ${target}`, at: now, by: req.user._id, byName: req.user.name, data: { from: expected === 'Curing' ? 'Active' : 'Curing', to: target } });
  await batch.save();
  await writeAudit({ req, action: 'batch.stage', targetType: 'Batch', targetId: batch._id, details: { batchId: batch.batchId, stage: target } });
  res.json({ batch: await buildBatchDetail(batch, await getSettings()) });
}));

router.post('/batches/:batchId/inspect', asyncHandler(async (req, res) => {
  const batch = await Batch.findOne({ societyId: req.user.societyId, batchId: String(req.params.batchId) });
  if (!batch) throw new HttpError(404, 'Batch not found');
  if (batch.stage !== 'Ready for Harvest' || batch.harvest) throw new HttpError(409, 'Inspection is only available at Ready for Harvest before harvesting');
  const decision = String(req.body?.decision || '');
  if (!['approved', 'rejected'].includes(decision)) throw new HttpError(422, 'Decision must be approved or rejected');
  const c = req.body?.checklist || {};
  const checklist = {
    temperatureOk: Boolean(c.temperatureOk),
    moistureOk: Boolean(c.moistureOk),
    noContaminants: Boolean(c.noContaminants),
    odourOk: Boolean(c.odourOk),
    curedEnough: Boolean(c.curedEnough),
  };
  const notes = String(req.body?.notes || '').trim().slice(0, 600);
  const settings = await getSettings();
  const now = new Date();
  if (decision === 'approved') {
    if (!Object.values(checklist).every(Boolean)) throw new HttpError(422, 'All inspection checklist items must be confirmed before approval');
    const curingDays = curingDaysOf(batch.toObject(), now);
    if (curingDays < settings.minCuringDays) {
      throw new HttpError(409, `Minimum curing period not met: ${round(curingDays, 1)} of ${settings.minCuringDays} days recorded`);
    }
    const hasReading = await SensorReading.exists({ batchId: batch.batchId });
    if (!hasReading) throw new HttpError(409, 'No sensor readings are recorded for this batch, so it cannot be approved');
  } else if (notes.length < 3) {
    throw new HttpError(422, 'Add notes explaining why the batch was rejected');
  }
  batch.inspection = {
    result: decision,
    checklist,
    notes,
    inspectedBy: req.user._id,
    inspectedAt: now,
    byName: req.user.name,
  };
  batch.events.push({
    type: decision === 'approved' ? 'inspection_approved' : 'inspection_rejected',
    title: decision === 'approved' ? 'Inspection approved' : 'Inspection rejected',
    at: now,
    by: req.user._id,
    byName: req.user.name,
    data: { checklist, notes },
  });
  await batch.save();
  await writeAudit({ req, action: 'inspection.record', targetType: 'Batch', targetId: batch._id, details: { batchId: batch.batchId, decision, notes, checklist } });
  if (decision === 'approved') {
    await notifyRole(req.user.societyId, ['society_admin'], {
      type: 'batch',
      title: `Batch ${batch.batchId} approved for harvest`,
      body: 'The operator approved the inspection. Harvest and packaging can now be recorded.',
      link: '/app/overview',
    });
  }
  res.json({ batch: await buildBatchDetail(batch, settings) });
}));

router.post('/batches/:batchId/harvest', asyncHandler(async (req, res) => {
  const batch = await Batch.findOne({ societyId: req.user.societyId, batchId: String(req.params.batchId) });
  if (!batch) throw new HttpError(404, 'Batch not found');
  if (batch.harvest) throw new HttpError(409, 'This batch has already been harvested');
  if (batch.stage !== 'Ready for Harvest') throw new HttpError(409, 'Batch must be at Ready for Harvest stage');
  if (batch.inspection?.result !== 'approved') throw new HttpError(409, 'An approved operator inspection is required before harvest');
  const finalWeightKg = Number(req.body?.finalWeightKg);
  if (!Number.isFinite(finalWeightKg) || finalWeightKg <= 0) throw new HttpError(422, 'Enter the measured final weight in kg');
  if (finalWeightKg > batch.startingWeightKg + 0.001) throw new HttpError(422, `Final weight cannot exceed the recorded starting weight of ${round(batch.startingWeightKg, 2)} kg`);
  const settings = await getSettings();
  const now = new Date();
  const curingDays = curingDaysOf(batch.toObject(), now);
  if (curingDays < settings.minCuringDays) throw new HttpError(409, `Minimum curing period not met (${settings.minCuringDays} days)`);
  const latest = await SensorReading.findOne({ batchId: batch.batchId }).sort({ timestamp: -1 }).lean();
  if (!latest) throw new HttpError(409, 'No final sensor reading is available for this batch');
  const finalWeight = round(finalWeightKg, 2);
  batch.harvest = {
    finalWeightKg: finalWeight,
    harvestedAt: now,
    harvestedBy: req.user._id,
    byName: req.user.name,
    finalMoisture: latest.moisture,
    curingDaysAtHarvest: round(curingDays, 1),
    peakTemperatureAtHarvest: round(batch.peakTemperature, 1),
  };
  batch.events.push({
    type: 'harvest',
    title: `Harvested with measured final weight ${finalWeight} kg`,
    at: now,
    by: req.user._id,
    byName: req.user.name,
    data: { finalWeightKg: finalWeight, finalMoisture: latest.moisture, curingDays: round(curingDays, 1) },
  });
  await batch.save();
  await writeAudit({ req, action: 'harvest.approval', targetType: 'Batch', targetId: batch._id, details: { batchId: batch.batchId, finalWeightKg: finalWeight, inspectionApprovedAt: batch.inspection.inspectedAt } });
  await notifyRole(req.user.societyId, ['society_admin'], {
    type: 'batch',
    title: `Batch ${batch.batchId} harvested`,
    body: `Measured final weight: ${finalWeight} kg. Pack bags to add stock to inventory.`,
    link: '/app/store',
  });
  res.json({ batch: await buildBatchDetail(batch, settings) });
}));

router.post('/batches/:batchId/pack', asyncHandler(async (req, res) => {
  const batch = await Batch.findOne({ societyId: req.user.societyId, batchId: String(req.params.batchId) });
  if (!batch) throw new HttpError(404, 'Batch not found');
  if (!batch.harvest || batch.inspection?.result !== 'approved') throw new HttpError(409, 'Only harvested, operator-approved batches can be packed');
  const bagCount = Number(req.body?.bagCount);
  const weightPerBagKg = Number(req.body?.weightPerBagKg);
  if (!Number.isInteger(bagCount) || bagCount < 1 || bagCount > 100) throw new HttpError(422, 'Bag count must be a whole number from 1 to 100');
  if (!Number.isFinite(weightPerBagKg) || weightPerBagKg < 0.25 || weightPerBagKg > 50) throw new HttpError(422, 'Weight per bag must be between 0.25 and 50 kg');
  const existing = await PackagedBag.find({ batchId: batch.batchId }).select('weightKg bagCode').lean();
  const existingKg = existing.reduce((s, g) => s + g.weightKg, 0);
  const total = round(bagCount * weightPerBagKg, 2);
  const remaining = round(batch.harvest.finalWeightKg - existingKg, 2);
  if (total > remaining + 0.001) throw new HttpError(422, `Packing ${total} kg exceeds the unpacked harvest weight of ${remaining} kg`);
  const settings = await getSettings();
  const intended = generateIntendedUse(batch.toObject(), settings);
  if (!intended.generated) throw new HttpError(409, 'Intended use cannot be generated for this batch');
  const society = await Society.findById(batch.societyId).lean();
  const now = new Date();
  const docs = [];
  for (let i = 0; i < bagCount; i += 1) {
    const n = existing.length + i + 1;
    docs.push({
      societyId: batch.societyId,
      batchId: batch.batchId,
      bagCode: `${society.code}-${batch.batchId}-B${String(n).padStart(2, '0')}`,
      weightKg: round(weightPerBagKg, 2),
      qrToken: randomToken(24),
      packedAt: now,
      packedBy: req.user._id,
      intendedUse: intended.label,
      status: 'in_stock',
    });
  }
  const bags = await PackagedBag.insertMany(docs);
  batch.totalPackedKg = round((batch.totalPackedKg || 0) + total, 2);
  batch.unlistedKg = round((batch.unlistedKg || 0) + total, 2);
  batch.events.push({
    type: 'packaging',
    title: `Packed ${bagCount} bag${bagCount > 1 ? 's' : ''} × ${round(weightPerBagKg, 2)} kg (${total} kg added to inventory)`,
    at: now,
    by: req.user._id,
    byName: req.user.name,
    data: { bagCount, weightPerBagKg, totalKg: total, intendedUse: intended.label },
  });
  await batch.save();
  await writeAudit({ req, action: 'batch.pack', targetType: 'Batch', targetId: batch._id, details: { batchId: batch.batchId, bagCount, weightPerBagKg, totalKg: total } });

  const out = [];
  for (const bag of bags) {
    const passportPath = `/passport/${bag.qrToken}`;
    const url = `${config.clientUrl}${passportPath}`;
    let qrDataUrl = '';
    try {
      qrDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 220, errorCorrectionLevel: 'M' });
    } catch {
      qrDataUrl = '';
    }
    out.push({
      id: String(bag._id),
      bagCode: bag.bagCode,
      weightKg: bag.weightKg,
      packedAt: bag.packedAt,
      intendedUse: bag.intendedUse,
      passportPath,
      passportUrl: url,
      qrDataUrl,
    });
  }
  const detail = await buildBatchDetail(batch, settings);
  res.status(201).json({ bags: out, batch: detail });
}));

/* =========================== Device controls =========================== */

router.get('/devices/:deviceId/controls', asyncHandler(async (req, res) => {
  const device = await scopedDevice(req, req.params.deviceId);
  const dashboard = await buildDashboard(req, device);
  const batch = await deviceBatch(device);
  const settings = await getSettings();
  const daily = nextDayCounters(device);
  res.json({
    ...dashboard,
    corrections: batch ? [...(batch.corrections || [])].sort((a, b) => new Date(b.at) - new Date(a.at)).map((c) => ({
      id: String(c._id),
      type: c.type,
      quantity: c.quantity,
      unit: c.unit,
      material: c.material || '',
      beforeMoisture: c.beforeMoisture,
      afterMoisture: c.afterMoisture,
      target: c.target,
      improved: c.improved,
      delta: c.delta,
      recheckPending: c.recheckPending,
      simulated: c.simulated,
      note: c.note || '',
      at: c.at,
      byName: c.byName || '',
    })) : [],
    limits: {
      sprayPerRunLimitL: settings.sprayPerRunLimitL,
      sprayDailyLimitL: settings.sprayDailyLimitL,
      sprayUsedTodayL: daily.sprayLitres,
      sprayRemainingTodayL: round(Math.max(0, settings.sprayDailyLimitL - daily.sprayLitres), 2),
      motorRunSeconds: settings.motorRunSeconds,
      motorDailyLimit: settings.motorDailyLimit,
      stirsToday: daily.stirCount,
      stirsRemainingToday: Math.max(0, settings.motorDailyLimit - daily.stirCount),
      moistureLow: settings.moistureLow,
      moistureHigh: settings.moistureHigh,
      moistureTarget: settings.moistureTarget,
    },
  });
}));

router.post('/devices/:deviceId/stir', asyncHandler(async (req, res) => {
  const device = await scopedDevice(req, req.params.deviceId);
  const settings = await getSettings();
  const batch = await deviceBatch(device);
  const latest = await SensorReading.findOne({ deviceId: device.deviceId }).sort({ timestamp: -1 }).lean();
  const block = stirBlockReason({ device, batch, settings, latest });
  if (block) throw new HttpError(409, block);
  const result = await performStir({ device, batch, settings, actor: req.user, automatic: false, req });
  res.json(result);
}));

router.post('/devices/:deviceId/spray', asyncHandler(async (req, res) => {
  const device = await scopedDevice(req, req.params.deviceId);
  const settings = await getSettings();
  const batch = await deviceBatch(device);
  const litres = Number(req.body?.litres);
  if (!Number.isFinite(litres) || litres <= 0) throw new HttpError(422, 'Enter a spray quantity in litres');
  if (device.emergencyStop) throw new HttpError(409, 'Emergency stop is active. Reset it before spraying.');
  if (!batch) throw new HttpError(409, 'No open batch on this unit');
  if (batch.stage === 'Ready for Harvest') throw new HttpError(409, 'This batch is drying for harvest. Spraying is blocked.');
  const latest = await SensorReading.findOne({ deviceId: device.deviceId }).sort({ timestamp: -1 }).lean();
  if (!latest || latest.moisture == null) throw new HttpError(409, 'No moisture reading is available yet');
  const before = latest.moisture;
  if (before >= settings.moistureLow) {
    throw new HttpError(409, `Moisture ${round(before, 1)}% is already at or above the dry threshold of ${settings.moistureLow}%. Spraying is blocked to prevent overwatering.`);
  }
  if (litres > settings.sprayPerRunLimitL + 0.0001) {
    throw new HttpError(422, `Requested ${litres} L exceeds the per-run spray limit of ${settings.sprayPerRunLimitL} L`);
  }
  const counters = nextDayCounters(device);
  if (counters.sprayLitres + litres > settings.sprayDailyLimitL + 0.0001) {
    throw new HttpError(409, `Requested ${litres} L exceeds the remaining daily spray limit (${round(Math.max(0, settings.sprayDailyLimitL - counters.sprayLitres), 2)} L left today)`);
  }
  const recommended = recommendedSprayLitres(batch.toObject(), before, settings);
  if (litres > recommended + 0.001) {
    throw new HttpError(422, `Requested ${litres} L exceeds the recommended ${recommended} L for the current moisture reading`);
  }
  const now = new Date();
  const commandId = randomToken(8);
  const target = settings.moistureTarget;
  counters.sprayLitres = round(counters.sprayLitres + litres, 2);
  device.counters = counters;
  const simulated = device.simulation;
  let reading = null;
  let correction;
  const beforeState = before;

  if (simulated) {
    if (!device.simState || !device.simState.boundBatchId || String(device.simState.boundBatchId) !== String(batch._id)) {
      device.simState = { temp: latest.temperature ?? 48, moisture: before, boundBatchId: batch._id };
    }
    const delta = litres * 3.2; // simulation model only: moisture response to a controlled spray
    device.simState.moisture = round(clamp(before + delta, 20, 75), 2);
    device.simState.temp = round(clamp((device.simState.temp ?? latest.temperature ?? 48) - 0.3, 20, 68), 2);
    reading = await processReading({
      device,
      batch,
      data: { temperature: round(device.simState.temp, 1), moisture: round(device.simState.moisture, 1), weightKg: latest.weightKg },
      source: 'simulated',
      timestamp: now,
    });
    const after = reading.moisture;
    const improved = Math.abs(target - after) < Math.abs(target - beforeState);
    correction = {
      type: 'spray',
      quantity: round(litres, 2),
      unit: 'L',
      beforeMoisture: beforeState,
      afterMoisture: after,
      target,
      improved,
      delta: round(after - beforeState, 2),
      recheckPending: false,
      simulated: true,
      at: now,
      by: req.user._id,
      byName: req.user.name,
    };
    batch.corrections.push(correction);
    batch.events.push({
      type: 'spray',
      title: `Sprayed ${round(litres, 2)} L of water`,
      at: now,
      by: req.user._id,
      byName: req.user.name,
      data: { litres: round(litres, 2), beforeMoisture: beforeState, afterMoisture: after, improved, simulated: true },
    });
    await batch.save();
  } else {
    device.commands.push({
      commandId,
      type: 'spray',
      payload: { litres: round(litres, 2) },
      status: 'pending',
      createdBy: req.user._id,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 2 * 60 * 1000),
    });
    await device.save();
    correction = {
      type: 'spray',
      quantity: round(litres, 2),
      unit: 'L',
      beforeMoisture: beforeState,
      afterMoisture: null,
      target,
      improved: null,
      delta: null,
      recheckPending: true,
      simulated: false,
      at: now,
      by: req.user._id,
      byName: req.user.name,
    };
    batch.corrections.push(correction);
    batch.events.push({
      type: 'spray_queued',
      title: `Spray command queued: ${round(litres, 2)} L (moisture recheck pending)`,
      at: now,
      by: req.user._id,
      byName: req.user.name,
      data: { litres: round(litres, 2), beforeMoisture: beforeState, commandId },
    });
    await batch.save();
  }

  await writeAudit({
    req,
    action: 'device_command',
    targetType: 'Device',
    targetId: device.deviceId,
    details: {
      command: 'spray',
      commandId,
      simulated,
      litres: round(litres, 2),
      beforeMoisture: beforeState,
      afterMoisture: correction.afterMoisture,
      improved: correction.improved,
      dailySprayUsedL: counters.sprayLitres,
      dailyLimitL: settings.sprayDailyLimitL,
    },
  });
  const fresh = await Device.findById(device._id);
  res.json({
    simulated,
    queued: !simulated,
    commandId,
    message: simulated
      ? `Sprayed ${round(litres, 2)} L. Moisture recheck: ${beforeState}% → ${correction.afterMoisture}% (${correction.improved ? 'improved' : 'not improved'}).`
      : 'Spray command queued. Moisture will be rechecked on the next hardware reading.',
    correction: { ...correction, _id: String(correction._id) },
    reading,
    latestReading: simulated ? reading : latest,
    counters: nextDayCounters(fresh),
  });
}));

router.post('/devices/:deviceId/dry-material', asyncHandler(async (req, res) => {
  const device = await scopedDevice(req, req.params.deviceId);
  const settings = await getSettings();
  const batch = await deviceBatch(device);
  if (!batch) throw new HttpError(409, 'No open batch on this unit');
  if (batch.stage === 'Ready for Harvest') throw new HttpError(409, 'This batch is at Ready for Harvest. Adding dry material is blocked at this stage.');
  const material = String(req.body?.material || '').trim();
  const quantityKg = Number(req.body?.quantityKg);
  const note = String(req.body?.note || '').trim().slice(0, 300);
  if (material.length < 2) throw new HttpError(422, 'Choose or enter a dry material');
  if (!Number.isFinite(quantityKg) || quantityKg < 0.1 || quantityKg > 20) throw new HttpError(422, 'Quantity must be between 0.1 and 20 kg');
  const latest = await SensorReading.findOne({ deviceId: device.deviceId }).sort({ timestamp: -1 }).lean();
  if (!latest || latest.moisture == null) throw new HttpError(409, 'No moisture reading is available yet');
  const before = latest.moisture;
  const target = settings.moistureTarget;
  const now = new Date();
  const simulated = device.simulation;
  let reading = null;
  let correction;

  if (simulated) {
    if (!device.simState || !device.simState.boundBatchId || String(device.simState.boundBatchId) !== String(batch._id)) {
      device.simState = { temp: latest.temperature ?? 48, moisture: before, boundBatchId: batch._id };
    }
    const drop = Math.min(12, quantityKg * 3.0); // simulation model only
    device.simState.moisture = round(clamp(before - drop, 20, 75), 2);
    batch.dryMaterialAddedKg = round((batch.dryMaterialAddedKg || 0) + quantityKg, 2);
    const weightKg = round(Math.max(0, Number(batch.startingWeightKg || 0) + batch.dryMaterialAddedKg), 2);
    reading = await processReading({
      device,
      batch,
      data: { temperature: latest.temperature != null ? round(latest.temperature, 1) : round(device.simState.temp, 1), moisture: round(device.simState.moisture, 1), weightKg },
      source: 'simulated',
      timestamp: now,
    });
    const after = reading.moisture;
    const improved = Math.abs(target - after) < Math.abs(target - before);
    correction = {
      type: 'dry_material',
      quantity: round(quantityKg, 2),
      unit: 'kg',
      material,
      beforeMoisture: before,
      afterMoisture: after,
      target,
      improved,
      delta: round(after - before, 2),
      recheckPending: false,
      simulated: true,
      note,
      at: now,
      by: req.user._id,
      byName: req.user.name,
    };
    batch.corrections.push(correction);
    batch.events.push({
      type: 'dry_material',
      title: `Added ${round(quantityKg, 2)} kg ${material}`,
      at: now,
      by: req.user._id,
      byName: req.user.name,
      data: { material, quantityKg: round(quantityKg, 2), beforeMoisture: before, afterMoisture: after, improved },
    });
    await batch.save();
  } else {
    batch.dryMaterialAddedKg = round((batch.dryMaterialAddedKg || 0) + quantityKg, 2);
    correction = {
      type: 'dry_material',
      quantity: round(quantityKg, 2),
      unit: 'kg',
      material,
      beforeMoisture: before,
      afterMoisture: null,
      target,
      improved: null,
      delta: null,
      recheckPending: true,
      simulated: false,
      note,
      at: now,
      by: req.user._id,
      byName: req.user.name,
    };
    batch.corrections.push(correction);
    batch.events.push({
      type: 'dry_material',
      title: `Added ${round(quantityKg, 2)} kg ${material} (moisture recheck pending)`,
      at: now,
      by: req.user._id,
      byName: req.user.name,
      data: { material, quantityKg: round(quantityKg, 2), beforeMoisture: before },
    });
    await batch.save();
  }

  await writeAudit({
    req,
    action: 'device_command',
    targetType: 'Device',
    targetId: device.deviceId,
    details: { command: 'add_dry_material', simulated, material, quantityKg: round(quantityKg, 2), beforeMoisture: before, afterMoisture: correction.afterMoisture, improved: correction.improved },
  });
  res.json({
    simulated,
    queued: false,
    recheckPending: correction.recheckPending,
    message: simulated
      ? `Added ${round(quantityKg, 2)} kg ${material}. Moisture recheck: ${before}% → ${correction.afterMoisture}% (${correction.improved ? 'improved' : 'not improved'}).`
      : `Logged ${round(quantityKg, 2)} kg ${material}. Moisture will be rechecked on the next hardware reading.`,
    correction: { ...correction, _id: String(correction._id) },
    reading,
    latestReading: simulated ? reading : latest,
  });
}));

router.post('/devices/:deviceId/emergency-stop', asyncHandler(async (req, res) => {
  const device = await scopedDevice(req, req.params.deviceId);
  const now = new Date();
  device.emergencyStop = true;
  device.emergencyStopAt = now;
  device.emergencyStopBy = req.user._id;
  for (const cmd of device.commands) {
    if (['pending', 'sent'].includes(cmd.status)) cmd.status = 'cancelled';
  }
  await device.save();
  const batch = await deviceBatch(device);
  if (batch) {
    batch.events.push({ type: 'emergency_stop', title: 'Emergency stop activated', at: now, by: req.user._id, byName: req.user.name, data: { simulated: device.simulation } });
    await batch.save();
  }
  await writeAudit({ req, action: 'device_command', targetType: 'Device', targetId: device.deviceId, details: { command: 'emergency_stop', simulated: device.simulation } });
  res.json({ ok: true, deviceId: device.deviceId, emergencyStop: true, emergencyStopAt: now, message: 'Emergency stop active. Stir and spray commands are blocked until reset.' });
}));

router.post('/devices/:deviceId/reset', asyncHandler(async (req, res) => {
  const device = await scopedDevice(req, req.params.deviceId);
  if (!device.emergencyStop) return res.json({ ok: true, deviceId: device.deviceId, emergencyStop: false, message: 'Emergency stop was not active.' });
  const now = new Date();
  device.emergencyStop = false;
  device.emergencyStopAt = null;
  device.emergencyStopBy = null;
  await device.save();
  const batch = await deviceBatch(device);
  if (batch) {
    batch.events.push({ type: 'emergency_reset', title: 'Emergency stop reset', at: now, by: req.user._id, byName: req.user.name, data: {} });
    await batch.save();
  }
  await writeAudit({ req, action: 'device_command', targetType: 'Device', targetId: device.deviceId, details: { command: 'reset_emergency_stop', simulated: device.simulation } });
  res.json({ ok: true, deviceId: device.deviceId, emergencyStop: false, message: 'Emergency stop reset. Inspect the unit before resuming operations.' });
}));

/* =============================== Alerts ================================ */

router.post('/alerts/:id/ack', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Alert not found');
  const alert = await Alert.findOne({ _id: req.params.id, societyId: req.user.societyId });
  if (!alert) throw new HttpError(404, 'Alert not found');
  if (alert.status === 'resolved') throw new HttpError(409, 'Resolved alerts cannot be acknowledged');
  if (alert.status === 'open') {
    alert.status = 'acknowledged';
    alert.acknowledgedBy = req.user._id;
    alert.acknowledgedByName = req.user.name;
    alert.acknowledgedAt = new Date();
    await alert.save();
    await writeAudit({ req, action: 'alert.acknowledge', targetType: 'Alert', targetId: alert._id, details: { type: alert.type } });
  }
  res.json({ alert: serializeAlert(alert.toObject()) });
}));

router.post('/alerts/:id/resolve', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Alert not found');
  const alert = await Alert.findOne({ _id: req.params.id, societyId: req.user.societyId });
  if (!alert) throw new HttpError(404, 'Alert not found');
  if (alert.status === 'resolved') throw new HttpError(409, 'Alert is already resolved');
  const now = new Date();
  if (alert.status === 'open') {
    alert.acknowledgedBy = req.user._id;
    alert.acknowledgedByName = req.user.name;
    alert.acknowledgedAt = now;
  }
  alert.status = 'resolved';
  alert.resolvedBy = req.user._id;
  alert.resolvedByName = req.user.name;
  alert.resolvedAt = now;
  await alert.save();
  await writeAudit({ req, action: 'alert.resolve', targetType: 'Alert', targetId: alert._id, details: { type: alert.type } });
  res.json({ alert: serializeAlert(alert.toObject()) });
}));

export default router;
