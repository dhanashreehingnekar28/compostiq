import crypto from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { connectDb } from './db.js';
import {
  Alert,
  AuditLog,
  Batch,
  Counter,
  Deposit,
  Device,
  DryWastePartner,
  Household,
  Listing,
  Notification,
  Order,
  PackagedBag,
  Review,
  ReuseRecord,
  SensorReading,
  Settings,
  Society,
  User,
} from './models.js';
import { sha256 } from './middleware.js';
import { SETTING_DEFAULTS, getSettings } from './services/core.js';
import { generateIntendedUse, getDepositStats, computeQuality } from './services/estimates.js';

const DAY = 86400000;
const HOUR = 3600000;
const token = (prefix) => `${prefix}-${crypto.randomBytes(18).toString('hex')}`;
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

function buildReadings({ societyId, deviceId, batchId, start, end, points, startTemp, peakTemp, peakFrac, endTemp, startMoisture, endMoisture, weightKg, phaseShiftMa = null }) {
  const rows = [];
  const total = end.getTime() - start.getTime();
  for (let i = 0; i < points; i += 1) {
    const f = points === 1 ? 1 : i / (points - 1);
    let temp;
    if (f <= peakFrac) {
      const x = peakFrac === 0 ? 1 : f / peakFrac;
      temp = startTemp + (peakTemp - startTemp) * (1 - (1 - x) ** 2);
    } else {
      const x = (f - peakFrac) / (1 - peakFrac);
      temp = peakTemp - (peakTemp - endTemp) * (x ** 0.85);
    }
    temp += Math.sin(i * 1.31) * 0.35;
    let moisture = startMoisture + (endMoisture - startMoisture) * (f ** 0.9) + Math.sin(i * 0.77) * 0.8;
    if (i === points - 1) {
      temp = endTemp;
      moisture = endMoisture;
    }
    const weight = i === points - 1 ? weightKg : weightKg * (0.86 + 0.14 * (i / (points - 1))) + Math.sin(i * 0.5) * 0.05;
    const ts = new Date(start.getTime() + total * f);
    rows.push({
      societyId,
      deviceId,
      batchId,
      temperature: r2(temp),
      moisture: r2(moisture),
      weightKg: i === points - 1 ? r2(weightKg) : r2(weight),
      timestamp: i === points - 1 ? end : ts,
      source: 'simulated',
      demo: true,
      fault: null,
    });
  }
  if (phaseShiftMa) {
    // Marker kept for readability; seed data does not shift timestamps.
  }
  return rows;
}

function timeline(statuses, baseDaysAgo, buyerName, sellerName, notes = {}) {
  return statuses.map((status, i) => ({
    status,
    at: new Date(Date.now() - baseDaysAgo * DAY + i * 0.6 * HOUR),
    byName: status === 'Requested' || (status === 'Cancelled' && notes.byBuyer) ? buyerName : sellerName,
    note: notes[status] || '',
  }));
}

export async function seedDatabase({ force = false, verbose = true } = {}) {
  const log = (...args) => { if (verbose && config.nodeEnv !== 'test') console.log(...args); };
  const existing = await Society.findOne({ code: 'GREENMEADOWS' }).lean();
  if (existing && !force) {
    log('[seed] Demo data already present; skipping.');
    return { seeded: false, alreadySeeded: true };
  }
  if (force) {
    log('[seed] Force seed: clearing existing CompostIQ collections...');
    await mongoose.connection.db.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes().catch(() => {})));
  }

  const now = new Date();
  const ago = (days) => new Date(now.getTime() - days * DAY);
  const hoursAgo = (h) => new Date(now.getTime() - h * HOUR);
  const passwordHash = await bcrypt.hash(config.seedDemoPassword, 10);
  const DEMO = true;

  /* ------------------------------ Societies ----------------------------- */
  const gm = await Society.create({
    name: 'Green Meadows Residency',
    code: 'GREENMEADOWS',
    area: 'Kothrud',
    city: 'Pune',
    address: 'Demo address: Green Meadows Residency, Kothrud, Pune',
    location: { lat: 18.5074, lng: 73.8077 },
    status: 'Active',
    shareBackPercent: 25,
    seededDemo: true,
  });
  const lv = await Society.create({
    name: 'Lakeview Heights',
    code: 'LAKEVIEW',
    area: 'Baner',
    city: 'Pune',
    address: 'Demo address: Lakeview Heights, Baner, Pune',
    location: { lat: 18.559, lng: 73.7868 },
    status: 'Onboarding',
    shareBackPercent: 0,
    seededDemo: true,
  });

  /* -------------------------------- Users ------------------------------- */
  const mkUser = (data) => User.create({ passwordHash, seededDemo: true, ...data });
  const asha = await mkUser({ name: 'Asha Rao', phone: '9876500001', email: 'asha.rao@demo.compostiq.local', role: 'resident', societyId: gm._id });
  const vikram = await mkUser({ name: 'Vikram Mehta', phone: '9876500002', role: 'resident', societyId: gm._id });
  const neha = await mkUser({ name: 'Neha Shah', phone: '9876500003', role: 'resident', societyId: gm._id });
  const suresh = await mkUser({ name: 'Suresh Iyer', phone: '9876500004', role: 'resident', societyId: gm._id });
  const farida = await mkUser({ name: 'Farida Khan', phone: '9876500005', role: 'resident', societyId: gm._id });
  const deepak = await mkUser({ name: 'Deepak Joshi', phone: '9876500006', role: 'resident', societyId: gm._id, active: false });
  const operator = await mkUser({ name: 'Rahul Patil', phone: '9876500010', email: 'rahul.patil@demo.compostiq.local', role: 'operator', societyId: gm._id });
  const societyAdmin = await mkUser({ name: 'Meera Kulkarni', phone: '9876500020', email: 'meera.kulkarni@demo.compostiq.local', role: 'society_admin', societyId: gm._id });
  const buyer = await mkUser({
    name: 'Kisan Nursery',
    phone: '9876500030',
    email: 'kisan.nursery@demo.compostiq.local',
    role: 'buyer',
    organisation: 'Kisan Nursery (Demo buyer)',
    addresses: [{ label: 'Nursery', line1: 'Demo address: Survey 14, Paud Road', line2: 'Kothrud', city: 'Pune', state: 'Maharashtra', pincode: '411038', lat: 18.5015, lng: 73.812, isDefault: true }],
  });
  const buyer2 = await mkUser({
    name: 'GreenLeaf Landscaping',
    phone: '9876500031',
    role: 'buyer',
    organisation: 'GreenLeaf Landscaping (Demo buyer)',
    addresses: [{ label: 'Office', line1: 'Demo address: GreenLeaf office, Wakad', line2: '', city: 'Pune', state: 'Maharashtra', pincode: '411057', lat: 18.5975, lng: 73.7625, isDefault: true }],
  });
  const platformAdmin = await mkUser({ name: 'CompostIQ Admin', phone: '9876500040', email: 'admin@demo.compostiq.local', role: 'platform_admin' });
  const lvOperator = await mkUser({ name: 'Karan Deshmukh', phone: '9876500011', role: 'operator', societyId: lv._id });
  const lvAdmin = await mkUser({ name: 'Anjali Nair', phone: '9876500021', role: 'society_admin', societyId: lv._id });

  /* ------------------------------ Households ---------------------------- */
  const mkHousehold = (societyId, code, residentName, phone, userId, active = true) =>
    Household.create({ societyId, code, residentName, phone, userId, active, seededDemo: true });
  const hhAsha = await mkHousehold(gm._id, 'HH-001', 'Asha Rao', '9876500001', asha._id);
  const hhVikram = await mkHousehold(gm._id, 'HH-002', 'Vikram Mehta', '9876500002', vikram._id);
  const hhNeha = await mkHousehold(gm._id, 'HH-003', 'Neha Shah', '9876500003', neha._id);
  const hhSuresh = await mkHousehold(gm._id, 'HH-004', 'Suresh Iyer', '9876500004', suresh._id);
  const hhFarida = await mkHousehold(gm._id, 'HH-005', 'Farida Khan', '9876500005', farida._id);
  await mkHousehold(gm._id, 'HH-006', 'Deepak Joshi', '9876500006', deepak._id, false);

  /* ------------------------------- Devices ------------------------------ */
  const mkKey = () => {
    const raw = `ciq_seed_${crypto.randomBytes(20).toString('hex')}`;
    return { hash: sha256(raw), last4: raw.slice(-4) };
  };
  const k1 = mkKey();
  const k2 = mkKey();
  const k3 = mkKey();
  const k4 = mkKey();
  const bin1 = await Device.create({
    societyId: gm._id, deviceId: 'GM-BIN-01', name: 'Bin 01 — Wet waste bay A', location: 'Wet waste yard, Gate 2',
    apiKeyHash: k1.hash, apiKeyLast4: k1.last4, simulation: true, active: true, lastSeenAt: hoursAgo(0.01),
    firmware: 'sim-2.0', lastStirAt: hoursAgo(30), seededDemo: true,
  });
  const bin2 = await Device.create({
    societyId: gm._id, deviceId: 'GM-BIN-02', name: 'Bin 02 — Wet waste bay B', location: 'Wet waste yard, Gate 2',
    apiKeyHash: k2.hash, apiKeyLast4: k2.last4, simulation: true, active: true, lastSeenAt: hoursAgo(0.01),
    firmware: 'sim-2.0', lastStirAt: hoursAgo(5), seededDemo: true,
  });
  await Device.create({
    societyId: gm._id, deviceId: 'GM-BIN-03', name: 'Bin 03 — New bay (hardware pending)', location: 'Wet waste yard, Gate 3',
    apiKeyHash: k3.hash, apiKeyLast4: k3.last4, simulation: false, active: true, lastSeenAt: null, firmware: '', seededDemo: true,
  });
  await Device.create({
    societyId: lv._id, deviceId: 'LV-BIN-01', name: 'Lakeview Bin 01 — Awaiting install', location: 'Basement utility area',
    apiKeyHash: k4.hash, apiKeyLast4: k4.last4, simulation: false, active: true, lastSeenAt: null, firmware: '', seededDemo: true,
  });

  /* ------------------------------- Batches ------------------------------ */
  const tok = () => token('pp');
  const b14 = await Batch.create({
    batchId: 'B-2026-014', societyId: gm._id, deviceId: 'GM-BIN-01', wasteType: 'Kitchen and garden wet waste',
    startingWeightKg: 38, date: ago(8), source: 'Wet waste bay A daily deposits', stage: 'Active',
    stageHistory: [{ stage: 'Active', at: ago(8), by: operator._id, byName: 'Rahul Patil' }],
    peakTemperature: 58.4, dryMaterialAddedKg: 0, seededDemo: true, passportToken: tok(),
    events: [
      { type: 'batch_created', title: 'Batch B-2026-014 started', at: ago(8), by: operator._id, byName: 'Rahul Patil', data: { wasteType: 'Kitchen and garden wet waste' } },
      { type: 'stir', title: 'Manual stir completed (max 30 s)', at: hoursAgo(30), by: operator._id, byName: 'Rahul Patil', data: { simulated: true } },
    ],
  });
  const b13 = await Batch.create({
    batchId: 'B-2026-013', societyId: gm._id, deviceId: 'GM-BIN-02', wasteType: 'Kitchen and garden wet waste',
    startingWeightKg: 93, date: ago(26), source: 'Wet waste bay B daily deposits', stage: 'Ready for Harvest',
    curingStartedAt: ago(19), readyAt: ago(3),
    stageHistory: [
      { stage: 'Active', at: ago(26), by: operator._id, byName: 'Rahul Patil' },
      { stage: 'Curing', at: ago(19), by: operator._id, byName: 'Rahul Patil' },
      { stage: 'Ready for Harvest', at: ago(3), by: operator._id, byName: 'Rahul Patil' },
    ],
    peakTemperature: 61.2, inspection: { result: 'pending', checklist: {}, notes: '' }, seededDemo: true, passportToken: tok(),
    events: [
      { type: 'batch_created', title: 'Batch B-2026-013 started', at: ago(26), by: operator._id, byName: 'Rahul Patil', data: { wasteType: 'Kitchen and garden wet waste' } },
      { type: 'stage_change', title: 'Stage changed to Curing', at: ago(19), by: operator._id, byName: 'Rahul Patil', data: { from: 'Active', to: 'Curing' } },
      { type: 'stage_change', title: 'Stage changed to Ready for Harvest', at: ago(3), by: operator._id, byName: 'Rahul Patil', data: { from: 'Curing', to: 'Ready for Harvest' } },
      { type: 'stir', title: 'Manual stir completed (max 30 s)', at: hoursAgo(5), by: operator._id, byName: 'Rahul Patil', data: { simulated: true } },
    ],
  });
  const harvest012 = ago(34);
  const b12 = await Batch.create({
    batchId: 'B-2026-012', societyId: gm._id, deviceId: 'GM-BIN-01', wasteType: 'Kitchen and garden wet waste',
    startingWeightKg: 120, date: ago(52), source: 'Wet waste bay A daily deposits', stage: 'Ready for Harvest',
    curingStartedAt: ago(46), readyAt: ago(40),
    stageHistory: [
      { stage: 'Active', at: ago(52), by: operator._id, byName: 'Rahul Patil' },
      { stage: 'Curing', at: ago(46), by: operator._id, byName: 'Rahul Patil' },
      { stage: 'Ready for Harvest', at: ago(40), by: operator._id, byName: 'Rahul Patil' },
    ],
    peakTemperature: 62.8,
    inspection: { result: 'approved', checklist: { temperatureOk: true, moistureOk: true, noContaminants: true, odourOk: true, curedEnough: true }, notes: 'Cured for 12 days, earthy odour, no visible contaminants. (Demo data)', inspectedBy: operator._id, inspectedAt: ago(36), byName: 'Rahul Patil' },
    harvest: { finalWeightKg: 32, harvestedAt: harvest012, harvestedBy: operator._id, byName: 'Rahul Patil', finalMoisture: 46.2, curingDaysAtHarvest: 12, peakTemperatureAtHarvest: 62.8 },
    totalPackedKg: 30, unlistedKg: 7.8, reservedKg: 2, soldKg: 5, reusedKg: 4, seededDemo: true, passportToken: tok(),
    events: [
      { type: 'batch_created', title: 'Batch B-2026-012 started', at: ago(52), by: operator._id, byName: 'Rahul Patil', data: {} },
      { type: 'stage_change', title: 'Stage changed to Curing', at: ago(46), by: operator._id, byName: 'Rahul Patil', data: { to: 'Curing' } },
      { type: 'stage_change', title: 'Stage changed to Ready for Harvest', at: ago(40), by: operator._id, byName: 'Rahul Patil', data: { to: 'Ready for Harvest' } },
      { type: 'inspection_approved', title: 'Inspection approved', at: ago(36), by: operator._id, byName: 'Rahul Patil', data: { notes: 'Cured for 12 days, earthy odour, no visible contaminants.' } },
      { type: 'harvest', title: 'Harvested with measured final weight 32 kg', at: harvest012, by: operator._id, byName: 'Rahul Patil', data: { finalWeightKg: 32, finalMoisture: 46.2, curingDays: 12 } },
      { type: 'packaging', title: 'Packed 12 bags × 2.5 kg (30 kg added to inventory)', at: ago(33), by: operator._id, byName: 'Rahul Patil', data: { bagCount: 12, weightPerBagKg: 2.5, totalKg: 30 } },
      { type: 'reuse', title: 'Internal reuse: 4 kg (society garden)', at: ago(20), by: societyAdmin._id, byName: 'Meera Kulkarni', data: { quantityKg: 4, purpose: 'society_garden' } },
    ],
  });
  const harvest010 = ago(54);
  const b10 = await Batch.create({
    batchId: 'B-2026-010', societyId: gm._id, deviceId: 'GM-BIN-02', wasteType: 'Kitchen and garden wet waste',
    startingWeightKg: 135, date: ago(78), source: 'Wet waste bay B daily deposits', stage: 'Ready for Harvest',
    curingStartedAt: ago(71), readyAt: ago(66),
    stageHistory: [
      { stage: 'Active', at: ago(78), by: operator._id, byName: 'Rahul Patil' },
      { stage: 'Curing', at: ago(71), by: operator._id, byName: 'Rahul Patil' },
      { stage: 'Ready for Harvest', at: ago(66), by: operator._id, byName: 'Rahul Patil' },
    ],
    peakTemperature: 59.6,
    inspection: { result: 'approved', checklist: { temperatureOk: true, moistureOk: true, noContaminants: true, odourOk: true, curedEnough: true }, notes: 'Extra cured, moisture at harvest 44.8%. (Demo data)', inspectedBy: operator._id, inspectedAt: ago(56), byName: 'Rahul Patil' },
    harvest: { finalWeightKg: 28.4, harvestedAt: harvest010, harvestedBy: operator._id, byName: 'Rahul Patil', finalMoisture: 44.8, curingDaysAtHarvest: 17, peakTemperatureAtHarvest: 59.6 },
    totalPackedKg: 27.5, unlistedKg: 8.5, reservedKg: 0, soldKg: 6, reusedKg: 3, seededDemo: true, passportToken: tok(),
    events: [
      { type: 'batch_created', title: 'Batch B-2026-010 started', at: ago(78), by: operator._id, byName: 'Rahul Patil', data: {} },
      { type: 'stage_change', title: 'Stage changed to Curing', at: ago(71), by: operator._id, byName: 'Rahul Patil', data: { to: 'Curing' } },
      { type: 'stage_change', title: 'Stage changed to Ready for Harvest', at: ago(66), by: operator._id, byName: 'Rahul Patil', data: { to: 'Ready for Harvest' } },
      { type: 'inspection_approved', title: 'Inspection approved', at: ago(56), by: operator._id, byName: 'Rahul Patil', data: {} },
      { type: 'harvest', title: 'Harvested with measured final weight 28.4 kg', at: harvest010, by: operator._id, byName: 'Rahul Patil', data: { finalWeightKg: 28.4, finalMoisture: 44.8, curingDays: 17 } },
      { type: 'packaging', title: 'Packed 11 bags × 2.5 kg (27.5 kg added to inventory)', at: ago(53), by: operator._id, byName: 'Rahul Patil', data: { bagCount: 11, weightPerBagKg: 2.5, totalKg: 27.5 } },
      { type: 'reuse', title: 'Internal reuse: 3 kg (residents)', at: ago(30), by: societyAdmin._id, byName: 'Meera Kulkarni', data: { quantityKg: 3, purpose: 'residents' } },
    ],
  });

  /* ------------------------- Sensor reading history --------------------- */
  const readings = [];
  readings.push(...buildReadings({ societyId: gm._id, deviceId: 'GM-BIN-01', batchId: 'B-2026-014', start: ago(8), end: new Date(now.getTime() - 4000), points: 70, startTemp: 42, peakTemp: 58.4, peakFrac: 0.42, endTemp: 51.4, startMoisture: 56, endMoisture: 36.5, weightKg: 38 }));
  readings.push(...buildReadings({ societyId: gm._id, deviceId: 'GM-BIN-02', batchId: 'B-2026-013', start: ago(26), end: new Date(now.getTime() - 4000), points: 110, startTemp: 40, peakTemp: 61.2, peakFrac: 0.3, endTemp: 31.2, startMoisture: 54, endMoisture: 41.2, weightKg: 93 }));
  readings.push(...buildReadings({ societyId: gm._id, deviceId: 'GM-BIN-01', batchId: 'B-2026-012', start: ago(52), end: harvest012, points: 64, startTemp: 41, peakTemp: 62.8, peakFrac: 0.32, endTemp: 35.5, startMoisture: 56, endMoisture: 46.2, weightKg: 120 }));
  readings.push(...buildReadings({ societyId: gm._id, deviceId: 'GM-BIN-02', batchId: 'B-2026-010', start: ago(78), end: harvest010, points: 72, startTemp: 40, peakTemp: 59.6, peakFrac: 0.33, endTemp: 34.4, startMoisture: 55, endMoisture: 44.8, weightKg: 135 }));
  await SensorReading.insertMany(readings);
  bin1.simState = { temp: 51.4, moisture: 36.5, boundBatchId: b14._id };
  bin2.simState = { temp: 31.2, moisture: 41.2, boundBatchId: b13._id };
  await bin1.save();
  await bin2.save();

  /* ------------------------------ Deposits ------------------------------ */
  const depositDocs = [];
  function addVerified({ household, batch, weights, firstDaysAgo, spreadDays, flaggedIndex = -1, flagReason = '' }) {
    weights.forEach((w, i) => {
      const frac = weights.length === 1 ? 0.5 : i / (weights.length - 1);
      const at = new Date(ago(firstDaysAgo - frac * spreadDays).getTime() - i * 2 * HOUR);
      const flagged = i === flaggedIndex;
      depositDocs.push({
        societyId: gm._id, householdId: household._id, batchId: batch.batchId, weightKg: w, deviceId: batch.deviceId,
        timestamp: at, verifiedBy: operator._id, verifiedAt: new Date(at.getTime() + 3 * HOUR), status: flagged ? 'flagged' : 'verified',
        contaminationFlag: flagged, reason: flagged ? flagReason : '', removedItems: flagged ? ['plastic'] : [],
        source: 'simulation', verifiedByName: flagged ? 'Rahul Patil' : 'Rahul Patil', seededDemo: true,
      });
    });
  }
  // B-2026-012: 120 kg verified across 5 households (Asha 45, Vikram 30, Neha 20, Suresh 15, Farida 10)
  addVerified({ household: hhAsha, batch: b12, weights: [5.2, 4.6, 5.0, 4.8, 5.4, 4.9, 5.1, 5.0, 5.0], firstDaysAgo: 50, spreadDays: 12 });
  addVerified({ household: hhVikram, batch: b12, weights: [5.0, 5.2, 4.8, 5.1, 4.9, 5.0], firstDaysAgo: 48, spreadDays: 10 });
  addVerified({ household: hhNeha, batch: b12, weights: [4.0, 4.2, 3.8, 4.1, 3.9], firstDaysAgo: 49, spreadDays: 9, flaggedIndex: 2, flagReason: 'Plastic wrapper found in the deposited wet waste.' });
  addVerified({ household: hhSuresh, batch: b12, weights: [4.0, 3.5, 4.0, 3.5], firstDaysAgo: 47, spreadDays: 8 });
  addVerified({ household: hhFarida, batch: b12, weights: [3.4, 3.3, 3.3], firstDaysAgo: 46, spreadDays: 6 });
  // B-2026-013: 93 kg verified (Asha 30, Vikram 25, Neha 18, Suresh 12, Farida 8)
  addVerified({ household: hhAsha, batch: b13, weights: [5.0, 5.0, 5.0, 5.0, 5.0, 5.0], firstDaysAgo: 24, spreadDays: 8 });
  addVerified({ household: hhVikram, batch: b13, weights: [5.0, 5.0, 5.0, 5.0, 5.0], firstDaysAgo: 23, spreadDays: 7 });
  addVerified({ household: hhNeha, batch: b13, weights: [4.5, 4.5, 4.5, 4.5], firstDaysAgo: 22, spreadDays: 6 });
  addVerified({ household: hhSuresh, batch: b13, weights: [4.0, 4.0, 4.0], firstDaysAgo: 21, spreadDays: 5 });
  addVerified({ household: hhFarida, batch: b13, weights: [4.0, 4.0], firstDaysAgo: 20, spreadDays: 3 });
  // B-2026-014: 30 kg verified + 8 kg pending = 38 kg
  addVerified({ household: hhAsha, batch: b14, weights: [4.8, 5.2], firstDaysAgo: 6, spreadDays: 3 });
  addVerified({ household: hhVikram, batch: b14, weights: [5.0], firstDaysAgo: 5, spreadDays: 1 });
  addVerified({ household: hhNeha, batch: b14, weights: [4.4], firstDaysAgo: 4, spreadDays: 1 });
  addVerified({ household: hhSuresh, batch: b14, weights: [3.6], firstDaysAgo: 3, spreadDays: 1 });
  addVerified({ household: hhFarida, batch: b14, weights: [3.2, 3.8], firstDaysAgo: 2, spreadDays: 1 });
  depositDocs.push({ societyId: gm._id, householdId: hhNeha._id, batchId: 'B-2026-014', weightKg: 4.2, deviceId: 'GM-BIN-01', timestamp: hoursAgo(2), status: 'pending', source: 'simulation', seededDemo: true });
  depositDocs.push({ societyId: gm._id, householdId: hhVikram._id, batchId: 'B-2026-014', weightKg: 3.8, deviceId: 'GM-BIN-01', timestamp: hoursAgo(0.5), status: 'pending', source: 'simulation', seededDemo: true });
  // B-2026-010: 135 kg verified (Vikram 80, Asha 20, Neha 15, Suresh 12, Farida 8)
  addVerified({ household: hhVikram, batch: b10, weights: Array(16).fill(5.0), firstDaysAgo: 76, spreadDays: 20 });
  addVerified({ household: hhAsha, batch: b10, weights: Array(4).fill(5.0), firstDaysAgo: 75, spreadDays: 15 });
  addVerified({ household: hhNeha, batch: b10, weights: Array(3).fill(5.0), firstDaysAgo: 74, spreadDays: 14 });
  addVerified({ household: hhSuresh, batch: b10, weights: Array(3).fill(4.0), firstDaysAgo: 73, spreadDays: 12 });
  addVerified({ household: hhFarida, batch: b10, weights: Array(2).fill(4.0), firstDaysAgo: 72, spreadDays: 10 });
  await Deposit.insertMany(depositDocs);

  /* ------------------------- Bags and inventory ------------------------- */
  const bags = [];
  for (let i = 1; i <= 12; i += 1) {
    bags.push({ societyId: gm._id, batchId: 'B-2026-012', bagCode: `GREENMEADOWS-B-2026-012-B${String(i).padStart(2, '0')}`, weightKg: 2.5, qrToken: tok(), packedAt: ago(33), packedBy: operator._id, intendedUse: 'Suitable for garden beds and potted plants', status: 'in_stock', seededDemo: true });
  }
  for (let i = 1; i <= 11; i += 1) {
    bags.push({ societyId: gm._id, batchId: 'B-2026-010', bagCode: `GREENMEADOWS-B-2026-010-B${String(i).padStart(2, '0')}`, weightKg: 2.5, qrToken: tok(), packedAt: ago(53), packedBy: operator._id, intendedUse: 'Suitable for garden beds and potted plants', status: 'in_stock', seededDemo: true });
  }
  const insertedBags = await PackagedBag.insertMany(bags);
  const bag012 = insertedBags.find((b) => b.batchId === 'B-2026-012');

  /* ------------------------------- Listings ----------------------------- */
  const settings = { ...SETTING_DEFAULTS, ...((await Settings.findOne({ key: 'global' }).lean())?.values || {}) };
  const qualityFor = async (batch) => {
    const stats = await getDepositStats(batch.societyId, batch.batchId);
    const quality = computeQuality(batch.toObject(), { settings, contaminationRatio: stats.contaminationRatio });
    const intended = generateIntendedUse(batch.toObject(), settings);
    return { quality, intended };
  };
  const q12 = await qualityFor(b12);
  const q10 = await qualityFor(b10);

  const lSoc012 = await Listing.create({
    societyId: gm._id, batchId: 'B-2026-012', sellerId: societyAdmin._id, sellerType: 'society', sellerName: 'Green Meadows Residency store',
    title: 'Cured compost — batch B-2026-012', description: 'Fully cured compost from the society smart bin. Every bag carries a QR compost passport linked to recorded batch data. (Demo data)',
    pricePerKg: 12, quantityKg: 14, availableKg: 8, reservedKg: 2, soldKg: 4, status: 'active', intendedUse: q12.intended.label,
    qualitySummary: q12.quality.qualitySummary, maturityLabel: q12.quality.maturityLabel, qualityScore: q12.quality.score, passportToken: b12.passportToken,
    approvedBy: societyAdmin._id, approvedAt: ago(33), publishedAt: ago(33), seededDemo: true,
  });
  const lRes012 = await Listing.create({
    societyId: gm._id, batchId: 'B-2026-012', sellerId: asha._id, sellerType: 'resident', sellerName: 'Verified resident seller · HH-001',
    title: 'Balcony surplus compost — share-back pack', description: 'My share-back allocation from batch B-2026-012, listed for neighbours and local buyers. (Demo data)',
    pricePerKg: 13, quantityKg: 3, availableKg: 2, reservedKg: 0, soldKg: 1, status: 'active', intendedUse: q12.intended.label,
    qualitySummary: q12.quality.qualitySummary, maturityLabel: q12.quality.maturityLabel, qualityScore: q12.quality.score, passportToken: b12.passportToken,
    approvedBy: societyAdmin._id, approvedAt: ago(12), publishedAt: ago(12), seededDemo: true,
  });
  const lPending = await Listing.create({
    societyId: gm._id, batchId: 'B-2026-012', sellerId: neha._id, sellerType: 'resident', sellerName: 'Verified resident seller · HH-003',
    title: 'Small-batch cured compost from HH-003', description: 'Part of my share-back allocation — waiting for Society Administrator approval. (Demo data)',
    pricePerKg: 12, quantityKg: 1.2, availableKg: 1.2, reservedKg: 0, soldKg: 0, status: 'pending_approval', intendedUse: q12.intended.label,
    qualitySummary: q12.quality.qualitySummary, maturityLabel: q12.quality.maturityLabel, qualityScore: q12.quality.score, passportToken: b12.passportToken,
    seededDemo: true,
  });
  const lSoc010 = await Listing.create({
    societyId: gm._id, batchId: 'B-2026-010', sellerId: societyAdmin._id, sellerType: 'society', sellerName: 'Green Meadows Residency store',
    title: 'Extra-cured compost — batch B-2026-010', description: 'Extra-cured batch from the society smart bin, turned and cured for 17 days before harvest. (Demo data)',
    pricePerKg: 15, quantityKg: 12, availableKg: 8, reservedKg: 0, soldKg: 4, status: 'active', intendedUse: q10.intended.label,
    qualitySummary: q10.quality.qualitySummary, maturityLabel: q10.quality.maturityLabel, qualityScore: q10.quality.score, passportToken: b10.passportToken,
    approvedBy: societyAdmin._id, approvedAt: ago(53), publishedAt: ago(53), seededDemo: true,
  });
  const lRes010 = await Listing.create({
    societyId: gm._id, batchId: 'B-2026-010', sellerId: vikram._id, sellerType: 'resident', sellerName: 'Verified resident seller · HH-002',
    title: 'Extra-cured terrace compost (share-back)', description: 'Share-back compost from batch B-2026-010, stored dry in a covered terrace. (Demo data)',
    pricePerKg: 14, quantityKg: 4, availableKg: 2, reservedKg: 0, soldKg: 2, status: 'active', intendedUse: q10.intended.label,
    qualitySummary: q10.quality.qualitySummary, maturityLabel: q10.quality.maturityLabel, qualityScore: q10.quality.score, passportToken: b10.passportToken,
    approvedBy: societyAdmin._id, approvedAt: ago(30), publishedAt: ago(30), seededDemo: true,
  });

  /* -------------------------------- Orders ------------------------------ */
  const addrKisan = { label: 'Nursery', line1: 'Demo address: Survey 14, Paud Road', line2: 'Kothrud', city: 'Pune', state: 'Maharashtra', pincode: '411038' };
  const addrGreen = { label: 'Office', line1: 'Demo address: GreenLeaf office, Wakad', line2: '', city: 'Pune', state: 'Maharashtra', pincode: '411057' };
  const item = (listing, qty) => ({ listingId: listing._id, batchId: listing.batchId, title: listing.title, quantityKg: qty, pricePerKg: listing.pricePerKg, lineTotal: r2(qty * listing.pricePerKg), photo: '' });
  const orderDocs = [];
  const mkOrder = ({ orderNo, buyerUser, buyerAddress, seller, listing, qty, status, createdDaysAgo, timelineStatuses, notes = {}, paymentStatus = 'pending', deliveryMethod = 'delivery', cancelledByBuyer = false, disputed = false, disputeNote = '' }) => {
    const line = item(listing, qty);
    const sellerName = seller === 'society' ? 'Green Meadows Residency store' : (seller === 'asha' ? 'Verified resident seller · HH-001' : 'Verified resident seller · HH-002');
    const sellerId = seller === 'society' ? societyAdmin._id : seller === 'asha' ? asha._id : vikram._id;
    const sellerType = seller === 'society' ? 'society' : 'resident';
    const buyerName = buyerUser.organisation || buyerUser.name;
    orderDocs.push({
      orderNo, societyId: gm._id, buyerId: buyerUser._id, buyerName, sellerId, sellerType, sellerName,
      items: [line], subtotal: line.lineTotal, totalAmount: line.lineTotal, status, paymentMethod: 'cash_on_delivery', paymentStatus,
      deliveryMethod, deliveryAddress: deliveryMethod === 'delivery' ? buyerAddress : null,
      timeline: timeline(timelineStatuses, createdDaysAgo, buyerName, sellerName, { ...notes, ...(cancelledByBuyer ? { byBuyer: true } : {}) }),
      cancelReason: status === 'Cancelled' ? notes.Cancelled || '' : '', disputed, disputeNote, seededDemo: true,
    });
  };
  mkOrder({ orderNo: 'ORD-1001', buyerUser: buyer, buyerAddress: addrKisan, seller: 'society', listing: lSoc010, qty: 4, status: 'Delivered', createdDaysAgo: 26, timelineStatuses: ['Requested', 'Confirmed', 'Dispatched', 'Delivered'], paymentStatus: 'collected', notes: { Confirmed: 'Stock reserved for this order.' } });
  mkOrder({ orderNo: 'ORD-1002', buyerUser: buyer2, buyerAddress: addrGreen, seller: 'society', listing: lSoc012, qty: 3, status: 'Delivered', createdDaysAgo: 14, timelineStatuses: ['Requested', 'Confirmed', 'Dispatched', 'Delivered'], paymentStatus: 'collected' });
  mkOrder({ orderNo: 'ORD-1003', buyerUser: buyer, buyerAddress: addrKisan, seller: 'society', listing: lSoc012, qty: 1, status: 'Delivered', createdDaysAgo: 10, timelineStatuses: ['Requested', 'Confirmed', 'Dispatched', 'Delivered'], paymentStatus: 'collected' });
  mkOrder({ orderNo: 'ORD-1004', buyerUser: buyer, buyerAddress: addrKisan, seller: 'asha', listing: lRes012, qty: 1, status: 'Delivered', createdDaysAgo: 8, timelineStatuses: ['Requested', 'Confirmed', 'Dispatched', 'Delivered'], paymentStatus: 'collected' });
  mkOrder({ orderNo: 'ORD-1005', buyerUser: buyer, buyerAddress: addrKisan, seller: 'vikram', listing: lRes010, qty: 2, status: 'Delivered', createdDaysAgo: 18, timelineStatuses: ['Requested', 'Confirmed', 'Dispatched', 'Delivered'], paymentStatus: 'collected' });
  mkOrder({ orderNo: 'ORD-1006', buyerUser: buyer, buyerAddress: addrKisan, seller: 'society', listing: lSoc012, qty: 2, status: 'Confirmed', createdDaysAgo: 1.2, timelineStatuses: ['Requested', 'Confirmed'], notes: { Confirmed: 'Stock reserved for this order.' } });
  mkOrder({ orderNo: 'ORD-1007', buyerUser: buyer2, buyerAddress: addrGreen, seller: 'society', listing: lSoc012, qty: 2, status: 'Requested', createdDaysAgo: 0.12, timelineStatuses: ['Requested'], notes: { Requested: 'Order placed. Stock is reserved only when the seller confirms.' } });
  mkOrder({ orderNo: 'ORD-1008', buyerUser: buyer2, buyerAddress: addrGreen, seller: 'vikram', listing: lRes010, qty: 2, status: 'Requested', createdDaysAgo: 0.2, timelineStatuses: ['Requested'], notes: { Requested: 'Order placed. Stock is reserved only when the seller confirms.' } });
  mkOrder({ orderNo: 'ORD-1009', buyerUser: buyer2, buyerAddress: addrGreen, seller: 'society', listing: lSoc010, qty: 1, status: 'Cancelled', createdDaysAgo: 6, timelineStatuses: ['Requested', 'Cancelled'], notes: { Cancelled: 'Changed quantity before confirmation.' }, cancelledByBuyer: true });
  const orders = await Order.insertMany(orderDocs);
  const orderByNo = new Map(orders.map((o) => [o.orderNo, o]));

  /* -------------------------------- Reviews ----------------------------- */
  await Review.insertMany([
    { orderId: orderByNo.get('ORD-1001')._id, listingId: lSoc010._id, batchId: 'B-2026-010', societyId: gm._id, buyerId: buyer._id, sellerId: societyAdmin._id, rating: 5, comment: 'Crumb structure and moisture were as described, and the passport QR matched the batch records. (Demo review)', seededDemo: true },
    { orderId: orderByNo.get('ORD-1002')._id, listingId: lSoc012._id, batchId: 'B-2026-012', societyId: gm._id, buyerId: buyer2._id, sellerId: societyAdmin._id, rating: 4, comment: 'Good cured batch and the bags were easy to handle at the site. (Demo review)', seededDemo: true },
    { orderId: orderByNo.get('ORD-1004')._id, listingId: lRes012._id, batchId: 'B-2026-012', societyId: gm._id, buyerId: buyer._id, sellerId: asha._id, rating: 5, comment: 'Well cured and clean, with a clear batch passport. (Demo review)', seededDemo: true },
    { orderId: orderByNo.get('ORD-1005')._id, listingId: lRes010._id, batchId: 'B-2026-010', societyId: gm._id, buyerId: buyer._id, sellerId: vikram._id, rating: 4, comment: 'Extra curing showed in the texture. Pickup was smooth. (Demo review)', seededDemo: true },
  ]);

  /* ------------------------- Reuse, partners, alerts -------------------- */
  await ReuseRecord.insertMany([
    { societyId: gm._id, batchId: 'B-2026-012', quantityKg: 4, purpose: 'society_garden', note: 'Demo data: used on community garden beds', recordedBy: societyAdmin._id, recordedByName: 'Meera Kulkarni', seededDemo: true },
    { societyId: gm._id, batchId: 'B-2026-010', quantityKg: 3, purpose: 'residents', note: 'Demo data: sapling distribution to households', recordedBy: societyAdmin._id, recordedByName: 'Meera Kulkarni', seededDemo: true },
  ]);

  await DryWastePartner.insertMany([
    { name: 'Demo partner — Kothrud dry waste drop-off centre', areas: ['Kothrud', 'Karve Nagar', 'Warje'], materials: ['paper', 'plastic', 'glass', 'metal'], type: 'dropoff', contactPhone: '000-000-0000 (demo placeholder)', bookingUrl: '', address: 'Demo address: Kothrud, Pune', status: 'confirmed', confirmedOn: ago(20), confirmedBy: platformAdmin._id, confirmedByName: 'CompostIQ Admin', seededDemo: true },
    { name: 'Demo partner — E-waste and clothes collection drive', areas: ['Kothrud', 'Baner'], materials: ['e-waste', 'clothes', 'paper'], type: 'dropoff', contactPhone: '000-000-0000 (demo placeholder)', bookingUrl: '', address: 'Demo address: Baner, Pune', status: 'confirmed', confirmedOn: ago(12), confirmedBy: platformAdmin._id, confirmedByName: 'CompostIQ Admin', seededDemo: true },
    { name: 'Demo partner — Doorstep recyclables pickup (awaiting confirmation)', areas: ['Kothrud', 'Baner'], materials: ['paper', 'plastic', 'metal'], type: 'pickup', contactPhone: '000-000-0000 (demo placeholder)', bookingUrl: '', address: 'Demo address: Kothrud, Pune', status: 'hidden', seededDemo: true },
  ]);

  await Alert.insertMany([
    { societyId: gm._id, deviceId: 'GM-BIN-01', batchId: b14._id, batchCode: 'B-2026-014', type: 'low_moisture', severity: 'medium', title: 'Low moisture: 36.5%', message: 'Moisture is below the 38% threshold. A controlled spray or moisture recheck is recommended.', data: { moisture: 36.5, threshold: 38, target: 50, demo: true }, status: 'open', createdAt: hoursAgo(0.4) },
    { societyId: gm._id, deviceId: 'GM-BIN-01', batchId: b14._id, batchCode: 'B-2026-014', type: 'stirring_due', severity: 'medium', title: 'Stirring is due', message: 'The batch has not been stirred for 30 hours (schedule: every 24 h).', data: { intervalHours: 24, overdueMinutes: 360, demo: true }, status: 'open', createdAt: hoursAgo(6) },
    { societyId: gm._id, deviceId: 'GM-BIN-01', batchId: b12._id, batchCode: 'B-2026-012', type: 'high_temperature', severity: 'high', title: 'High temperature: 66.1 °C', message: 'Temperature went above the configured limit of 65 °C. Stirring improved airflow and the reading came back into range.', data: { temperature: 66.1, threshold: 65, demo: true }, status: 'resolved', acknowledgedBy: operator._id, acknowledgedByName: 'Rahul Patil', acknowledgedAt: ago(47), resolvedBy: operator._id, resolvedByName: 'Rahul Patil', resolvedAt: ago(47), createdAt: ago(47.5) },
  ]);

  /* ----------------------------- Notifications -------------------------- */
  await Notification.insertMany([
    { userId: asha._id, societyId: gm._id, type: 'deposit', title: 'Deposit verified: 5.2 kg', body: 'Recorded in batch B-2026-014.', link: '/app/deposits', read: false, createdAt: hoursAgo(5) },
    { userId: asha._id, societyId: gm._id, type: 'order', title: 'Order ORD-1004 was delivered', body: '1 kg Balcony surplus compost — share-back pack. Leave a review if you have not yet.', link: '/app/shop?view=orders', read: false, createdAt: ago(6) },
    { userId: operator._id, societyId: gm._id, type: 'deposit', title: 'New deposit awaiting verification', body: '4.2 kg recorded in batch B-2026-014.', link: '/app/deposits', read: false, createdAt: hoursAgo(2) },
    { userId: operator._id, societyId: gm._id, type: 'deposit', title: 'New deposit awaiting verification', body: '3.8 kg recorded in batch B-2026-014.', link: '/app/deposits', read: false, createdAt: hoursAgo(0.5) },
    { userId: operator._id, societyId: gm._id, type: 'alert', title: 'Alert: Low moisture: 36.5%', body: 'Moisture is below the 38% threshold. A controlled spray or moisture recheck is recommended.', link: '/app/dashboard', read: false, createdAt: hoursAgo(0.4) },
    { userId: operator._id, societyId: gm._id, type: 'batch', title: 'Batch B-2026-013 reached Ready for Harvest', body: 'Inspect the batch to approve or reject it before harvest.', link: '/app/batches', read: true, createdAt: ago(3) },
    { userId: societyAdmin._id, societyId: gm._id, type: 'approval', title: 'Resident listing awaiting approval', body: 'Verified resident seller · HH-003 listed 1.2 kg from batch B-2026-012.', link: '/app/residents', read: false, createdAt: ago(0.6) },
    { userId: societyAdmin._id, societyId: gm._id, type: 'order', title: 'Order ORD-1006 confirmed', body: 'Stock for 2 kg Cured compost — batch B-2026-012 is reserved. Dispatch when ready.', link: '/app/orders', read: false, createdAt: ago(1) },
    { userId: societyAdmin._id, societyId: gm._id, type: 'order', title: 'New order ORD-1007', body: 'GreenLeaf Landscaping requested 2 kg Cured compost — batch B-2026-012.', link: '/app/orders', read: false, createdAt: hoursAgo(2.9) },
    { userId: buyer._id, societyId: gm._id, type: 'order', title: 'Order ORD-1006 is now Confirmed', body: 'Stock reserved for 2 kg Cured compost — batch B-2026-012.', link: '/app/orders', read: false, createdAt: ago(1) },
    { userId: buyer._id, societyId: gm._id, type: 'order', title: 'Order ORD-1003 was delivered', body: '1 kg Cured compost — batch B-2026-012. You can leave a review.', link: '/app/orders', read: false, createdAt: ago(8) },
    { userId: platformAdmin._id, societyId: null, type: 'info', title: 'Welcome to the CompostIQ platform console', body: 'Demo data is loaded for Green Meadows Residency (Active) and Lakeview Heights (Onboarding).', link: '/app/overview', read: false, createdAt: hoursAgo(1) },
  ]);

  /* --------------------------------- Audit ------------------------------- */
  await AuditLog.insertMany([
    { actorId: platformAdmin._id, actorRole: 'platform_admin', actorName: 'CompostIQ Admin', action: 'demo.seed', targetType: 'System', targetId: 'demo', details: { note: 'Demo data seeded' }, createdAt: ago(0.02) },
    { actorId: operator._id, actorRole: 'operator', actorName: 'Rahul Patil', societyId: gm._id, action: 'inspection.record', targetType: 'Batch', targetId: String(b12._id), details: { batchId: 'B-2026-012', decision: 'approved' }, createdAt: ago(36) },
    { actorId: operator._id, actorRole: 'operator', actorName: 'Rahul Patil', societyId: gm._id, action: 'harvest.approval', targetType: 'Batch', targetId: String(b12._id), details: { batchId: 'B-2026-012', finalWeightKg: 32 }, createdAt: ago(34) },
    { actorId: operator._id, actorRole: 'operator', actorName: 'Rahul Patil', societyId: gm._id, action: 'device_command', targetType: 'Device', targetId: 'GM-BIN-01', details: { command: 'stir', simulated: true, batchId: 'B-2026-014' }, createdAt: hoursAgo(30) },
    { actorId: operator._id, actorRole: 'operator', actorName: 'Rahul Patil', societyId: gm._id, action: 'deposit.verify', targetType: 'Deposit', targetId: 'seed', details: { note: 'Multiple seeded deposits verified' }, createdAt: hoursAgo(12) },
    { actorId: societyAdmin._id, actorRole: 'society_admin', actorName: 'Meera Kulkarni', societyId: gm._id, action: 'settings.shareback', targetType: 'Society', targetId: String(gm._id), details: { from: 0, to: 25, note: 'Share-back enabled for Green Meadows Residency' }, createdAt: ago(40) },
    { actorId: societyAdmin._id, actorRole: 'society_admin', actorName: 'Meera Kulkarni', societyId: gm._id, action: 'reuse.record', targetType: 'Batch', targetId: String(b12._id), details: { batchId: 'B-2026-012', quantityKg: 4, purpose: 'society_garden' }, createdAt: ago(20) },
    { actorId: buyer._id, actorRole: 'buyer', actorName: 'Kisan Nursery (Demo buyer)', societyId: gm._id, action: 'order.create', targetType: 'Order', targetId: String(orderByNo.get('ORD-1001')._id), details: { orderNo: 'ORD-1001', totalAmount: 60 }, createdAt: ago(26) },
  ]);

  /* ---------------------- Settings, counters, wishlist ------------------ */
  await Settings.findOneAndUpdate({ key: 'global' }, { $set: { values: SETTING_DEFAULTS, updatedBy: platformAdmin._id } }, { upsert: true });
  await Counter.insertMany([
    { key: `household:${gm._id}`, seq: 6 },
    { key: `household:${lv._id}`, seq: 0 },
    { key: 'batch:2026', seq: 14 },
    { key: 'order', seq: 1009 },
  ]);

  log('[seed] Demo data created: 2 societies, 15 users, 4 devices, 4 batches, 5 listings, 9 orders.');
  return {
    seeded: true,
    summary: {
      societies: 2,
      users: 15,
      households: 6,
      devices: 4,
      batches: 4,
      deposits: depositDocs.length,
      listings: 5,
      orders: 9,
      readings: readings.length,
      passportSamples: { bag: bag012.qrToken, batch: b12.passportToken },
    },
  };
}

export async function ensureSeeded() {
  if (!config.autoSeed && !config.demoMode) return { seeded: false, skipped: true };
  const existing = await Society.findOne({ code: 'GREENMEADOWS' }).lean();
  if (existing) return { seeded: false, alreadySeeded: true };
  return seedDatabase({ force: false });
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/src/seed.js');
if (isMain) {
  try {
    await connectDb();
    const force = process.argv.includes('--force');
    const result = await seedDatabase({ force });
    console.log(JSON.stringify(result, null, 2));
    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error('[seed] failed:', err);
    process.exit(1);
  }
}
