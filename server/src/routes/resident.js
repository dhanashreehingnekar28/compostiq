import crypto from 'node:crypto';
import express from 'express';
import {
  Batch,
  Deposit,
  DepositSession,
  Device,
  DryWastePartner,
  Household,
  Listing,
  Order,
  RefreshSession,
  Society,
  User,
} from '../models.js';
import { authRequired, requireRole } from '../middleware.js';
import { HttpError, asyncHandler, monthKey, round } from '../utils.js';
import { writeAudit } from '../services/core.js';
import { computeShareBack, isBatchListable } from '../services/estimates.js';
import { recordDepositFromSession } from '../services/operations.js';

const router = express.Router();
router.use(authRequired, requireRole('resident'));

async function getActiveHousehold(req) {
  const household = await Household.findOne({ userId: req.user._id, societyId: req.user.societyId, active: true });
  if (!household) throw new HttpError(403, 'This household account is no longer active');
  return household;
}

async function getResidentContext(req) {
  const household = await getActiveHousehold(req);
  const society = await Society.findById(req.user.societyId).lean();
  return { household, society };
}

async function shareBackForHousehold({ society, household, deposits, listings }) {
  const percent = Number(society.shareBackPercent || 0);
  if (percent <= 0) {
    return { enabled: false, percent: 0, totalAvailableKg: 0, batches: [], reason: 'Share-back is off until the Society Administrator sets a percentage.' };
  }
  const harvested = await Batch.find({
    societyId: society._id,
    'harvest.finalWeightKg': { $gt: 0 },
    'inspection.result': 'approved',
  }).sort({ 'harvest.harvestedAt': -1 }).lean();
  const batches = [];
  for (const batch of harvested) {
    const batchDeposits = await Deposit.find({ societyId: society._id, batchId: batch.batchId, status: { $in: ['verified', 'flagged'] } }).select('householdId weightKg').lean();
    const totalVerified = batchDeposits.reduce((s, d) => s + d.weightKg, 0);
    const ownVerified = batchDeposits.filter((d) => String(d.householdId) === String(household._id)).reduce((s, d) => s + d.weightKg, 0);
    const allocationKg = computeShareBack(society, batch, ownVerified, totalVerified);
    const rel = listings.filter((l) => l.batchId === batch.batchId && hasAllocation(l));
    const usedKg = round(
      rel.reduce((s, l) => {
        if (['active', 'paused', 'pending_approval'].includes(l.status)) return s + (l.availableKg || 0) + (l.reservedKg || 0) + (l.soldKg || 0);
        return s + (l.reservedKg || 0) + (l.soldKg || 0);
      }, 0),
      2
    );
    batches.push({
      batchId: batch.batchId,
      finalWeightKg: batch.harvest.finalWeightKg,
      harvestedAt: batch.harvest.harvestedAt,
      ownVerifiedKg: round(ownVerified, 2),
      totalVerifiedKg: round(totalVerified, 2),
      shareOfDeposits: totalVerified > 0 ? round(ownVerified / totalVerified, 4) : 0,
      allocationKg,
      usedKg,
      availableKg: Math.max(0, round(allocationKg - usedKg, 2)),
      formula: 'your verified kg ÷ batch verified kg × share-back % × final harvest kg',
    });
  }
  const totalAvailableKg = round(batches.reduce((s, b) => s + b.availableKg, 0), 2);
  return { enabled: true, percent, totalAvailableKg, batches, formula: 'household verified deposit share × society share-back % × final harvest weight' };
}

function hasAllocation(listing) {
  // Listings created by this resident. Caller passes only listings for a batch, so filter by seller in caller if needed.
  return true;
}

/* --------------------------------- Home -------------------------------- */
router.get('/home', asyncHandler(async (req, res) => {
  const { household, society } = await getResidentContext(req);
  const deposits = await Deposit.find({ societyId: society._id, householdId: household._id }).sort({ timestamp: -1 }).lean();
  const totalKg = round(deposits.reduce((s, d) => s + d.weightKg, 0), 2);
  const thisMonth = monthKey(new Date());
  const monthDeposits = deposits.filter((d) => monthKey(d.timestamp) === thisMonth);
  const monthKg = round(monthDeposits.reduce((s, d) => s + d.weightKg, 0), 2);

  const currentBatch = await Batch.findOne({
    societyId: society._id,
    stage: 'Active',
    harvest: null,
  }).sort({ date: -1 }).lean();
  let contribution = null;
  let depositBin = null;
  if (currentBatch) {
    const own = deposits.filter((d) => d.batchId === currentBatch.batchId);
    const ownKg = round(own.reduce((s, d) => s + d.weightKg, 0), 2);
    contribution = {
      batchId: currentBatch.batchId,
      batchStage: currentBatch.stage,
      ownKg,
      batchWeightKg: round(currentBatch.startingWeightKg, 2),
      sharePercent: currentBatch.startingWeightKg > 0 ? round((ownKg / currentBatch.startingWeightKg) * 100, 1) : 0,
      depositsCount: own.length,
    };
    depositBin = await Device.findOne({ societyId: society._id, deviceId: currentBatch.deviceId, active: true })
      .select('deviceId name location simulation')
      .lean();
  }

  const verified = deposits.filter((d) => d.status !== 'pending');
  const flagged = verified.filter((d) => d.contaminationFlag || d.status === 'flagged');
  const score = verified.length ? Math.round(((verified.length - flagged.length) / verified.length) * 100) : 100;
  const tips = [
    'Keep plastic, glass and metal wrappers out of the wet-waste bin.',
    'Fruit peels, vegetable peels and tea leaves are suitable. Drain excess liquid.',
    'Rinse coconut shells and fibrous scraps; large pieces break down faster when cut small.',
  ];
  const lastFlag = flagged.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0];
  if (lastFlag) {
    const removed = lastFlag.removedItems?.length ? ` Removed: ${lastFlag.removedItems.join(', ')}.` : '';
    tips.unshift(`Your last flag was on ${new Date(lastFlag.timestamp).toLocaleDateString()}: ${lastFlag.reason || 'contamination reported'}.${removed}`);
  }

  const ownListings = await Listing.find({ societyId: society._id, sellerId: req.user._id, sellerType: 'resident' }).lean();
  const shareBack = await shareBackForHousehold({ society, household, deposits, listings: ownListings });

  const openOrders = await Order.countDocuments({
    $or: [{ buyerId: req.user._id }, { sellerId: req.user._id }],
    status: { $in: ['Requested', 'Confirmed', 'Dispatched'] },
  });

  const activeSession = await DepositSession.findOne({
    userId: req.user._id,
    status: 'open',
    expiresAt: { $gt: new Date() },
  }).lean();

  res.json({
    household: { code: household.code, active: household.active },
    society: { name: society.name, area: society.area, city: society.city, shareBackPercent: society.shareBackPercent },
    totals: { totalKg, monthKg, depositsCount: deposits.length, pendingCount: deposits.filter((d) => d.status === 'pending').length },
    currentBatch: contribution,
    segregation: { score, verifiedCount: verified.length, flaggedCount: flagged.length, tips },
    shareBack,
    openOrders,
    activeSession: activeSession ? { id: String(activeSession._id), expiresAt: activeSession.expiresAt, deviceId: activeSession.deviceId, batchId: activeSession.batchId } : null,
    depositBin,
  });
}));

/* ------------------------------- Deposits ------------------------------ */
router.get('/deposits', asyncHandler(async (req, res) => {
  const household = await getActiveHousehold(req);
  const all = await Deposit.find({ societyId: req.user.societyId, householdId: household._id }).sort({ timestamp: -1 }).lean();
  const batches = [...new Set(all.map((d) => d.batchId))];
  const months = [...new Set(all.map((d) => monthKey(d.timestamp)))].sort().reverse();
  let filtered = all;
  if (req.query.month) filtered = filtered.filter((d) => monthKey(d.timestamp) === String(req.query.month));
  if (req.query.batchId) filtered = filtered.filter((d) => d.batchId === String(req.query.batchId));
  res.json({
    householdId: household.code,
    deposits: filtered.map((d) => ({
      id: String(d._id),
      date: d.timestamp,
      weightKg: d.weightKg,
      batchId: d.batchId,
      status: d.status,
      contaminationFlag: d.contaminationFlag,
      reason: d.reason || '',
      removedItems: d.removedItems || [],
      source: d.source,
      verifiedAt: d.verifiedAt,
      verifiedByName: d.verifiedByName || '',
      seededDemo: Boolean(d.seededDemo),
    })),
    batches,
    months,
    counts: {
      total: all.length,
      pending: all.filter((d) => d.status === 'pending').length,
      flagged: all.filter((d) => d.contaminationFlag).length,
    },
  });
}));

/* --------------------------- Deposit sessions -------------------------- */
router.post('/deposits/sessions', asyncHandler(async (req, res) => {
  const { household, society } = await getResidentContext(req);
  const now = new Date();

  // Expire timed-out sessions and enforce one active session per bin.
  await DepositSession.updateMany({ status: 'open', expiresAt: { $lte: now } }, { $set: { status: 'expired' } });

  let device = null;
  let batch = null;
  if (req.body?.deviceId) {
    device = await Device.findOne({ societyId: society._id, deviceId: String(req.body.deviceId), active: true });
    if (!device) throw new HttpError(404, 'Bin not found in your society');
    batch = await Batch.findOne({ societyId: society._id, deviceId: device.deviceId, stage: 'Active', harvest: null }).sort({ date: -1 });
    if (!batch) throw new HttpError(409, 'This bin has no active batch accepting deposits right now');
  } else {
    const activeBatches = await Batch.find({ societyId: society._id, stage: 'Active', harvest: null }).sort({ date: -1 });
    for (const b of activeBatches) {
      const d = await Device.findOne({ societyId: society._id, deviceId: b.deviceId, active: true });
      if (d) {
        device = d;
        batch = b;
        break;
      }
    }
  }
  if (!device || !batch) throw new HttpError(409, 'No active composting batch is open for deposits. Ask the operator to start a batch.');

  const other = await DepositSession.findOne({ deviceId: device.deviceId, status: 'open', expiresAt: { $gt: now } });
  if (other && String(other.userId) !== String(req.user._id)) {
    throw new HttpError(409, 'This bin is currently in use for another deposit. Try again in a moment.');
  }
  if (other) {
    other.status = 'cancelled';
    await other.save();
  }

  const session = await DepositSession.create({
    societyId: society._id,
    deviceId: device.deviceId,
    batchId: batch.batchId,
    householdId: household._id,
    userId: req.user._id,
    status: 'open',
    expiresAt: new Date(now.getTime() + 120000),
  });

  res.status(201).json({
    session: {
      id: String(session._id),
      deviceId: device.deviceId,
      deviceName: device.name,
      simulated: device.simulation,
      batchId: batch.batchId,
      status: session.status,
      expiresAt: session.expiresAt,
    },
  });
}));

router.get('/deposits/sessions/:id', asyncHandler(async (req, res) => {
  await getActiveHousehold(req);
  const session = await DepositSession.findOne({ _id: req.params.id, userId: req.user._id }).lean();
  if (!session) throw new HttpError(404, 'Deposit session not found');
  if (session.status === 'open' && session.expiresAt.getTime() <= Date.now()) {
    await DepositSession.updateOne({ _id: session._id }, { $set: { status: 'expired' } });
    session.status = 'expired';
  }
  let deposit = null;
  if (session.depositId) {
    const d = await Deposit.findById(session.depositId).lean();
    if (d) deposit = { id: String(d._id), weightKg: d.weightKg, batchId: d.batchId, status: d.status, date: d.timestamp };
  }
  res.json({
    session: {
      id: String(session._id),
      deviceId: session.deviceId,
      batchId: session.batchId,
      status: session.status,
      expiresAt: session.expiresAt,
      simulated: Boolean((await Device.findOne({ deviceId: session.deviceId }).select('simulation').lean())?.simulation),
    },
    deposit,
  });
}));

router.post('/deposits/sessions/:id/cancel', asyncHandler(async (req, res) => {
  const session = await DepositSession.findOne({ _id: req.params.id, userId: req.user._id, status: 'open' });
  if (!session) throw new HttpError(409, 'This deposit session is no longer open');
  session.status = 'cancelled';
  await session.save();
  res.json({ ok: true });
}));

router.post('/deposits/sessions/:id/simulate', asyncHandler(async (req, res) => {
  await getActiveHousehold(req);
  const session = await DepositSession.findOne({ _id: req.params.id, userId: req.user._id });
  if (!session) throw new HttpError(404, 'Deposit session not found');
  const device = await Device.findOne({ deviceId: session.deviceId, societyId: req.user.societyId });
  if (!device) throw new HttpError(404, 'Bin not found');
  if (!device.simulation) {
    throw new HttpError(409, 'This bin is connected to hardware. Open the lid by hand and place your waste; the weight will arrive from the bin.');
  }
  const requested = Number(req.body?.weightKg);
  const weightKg = Number.isFinite(requested) && requested > 0 ? requested : round(1.6 + Math.random() * 2.8, 2);
  if (weightKg < 0.1 || weightKg > 25) throw new HttpError(422, 'Simulated deposit weight must be between 0.1 and 25 kg');
  const deposit = await recordDepositFromSession(session, weightKg, 'simulation');
  await writeAudit({
    req,
    action: 'deposit.recorded',
    targetType: 'Deposit',
    targetId: deposit._id,
    details: { weightKg: deposit.weightKg, batchId: deposit.batchId, source: 'simulation', demo: true },
  });
  res.status(201).json({
    deposit: {
      id: String(deposit._id),
      weightKg: deposit.weightKg,
      batchId: deposit.batchId,
      status: deposit.status,
      date: deposit.timestamp,
      source: deposit.source,
      confirmation: `Weight recorded: ${deposit.weightKg} kg in batch ${deposit.batchId}. Awaiting operator verification.`,
    },
  });
}));

/* ------------------------------ Dry waste ------------------------------ */
router.get('/dry-waste', asyncHandler(async (req, res) => {
  await getActiveHousehold(req);
  const filter = { status: 'confirmed' };
  if (req.query.material) filter.materials = String(req.query.material);
  let partners = await DryWastePartner.find(filter).sort({ confirmedOn: -1, name: 1 }).lean();
  const area = String(req.query.area || '').trim().toLowerCase();
  if (area) partners = partners.filter((p) => (p.areas || []).some((a) => a.toLowerCase() === area));
  const all = await DryWastePartner.find({ status: 'confirmed' }).select('areas materials').lean();
  const areas = [...new Set(all.flatMap((p) => p.areas || []))].sort();
  res.json({
    label: 'Maintained by CompostIQ, check availability with the partner',
    partners: partners.map((p) => ({
      id: String(p._id),
      name: p.name,
      areas: p.areas,
      materials: p.materials,
      type: p.type,
      contactPhone: p.contactPhone,
      bookingUrl: p.bookingUrl,
      address: p.address,
      confirmedOn: p.confirmedOn,
      confirmedByName: p.confirmedByName,
    })),
    areas,
    materials: ['paper', 'plastic', 'glass', 'metal', 'e-waste', 'clothes'],
  });
}));

/* ------------------------------- Privacy ------------------------------- */
router.get('/privacy', asyncHandler(async (req, res) => {
  const { household, society } = await getResidentContext(req);
  const deposits = await Deposit.find({ householdId: household._id }).select('weightKg status contaminationFlag timestamp').lean();
  const listingsCount = await Listing.countDocuments({ sellerId: req.user._id, sellerType: 'resident' });
  const ordersCount = await Order.countDocuments({ $or: [{ buyerId: req.user._id }, { sellerId: req.user._id }] });
  res.json({
    householdCode: household.code,
    societyName: society.name,
    stored: {
      household: {
        householdCode: household.code,
        residentName: household.residentName || null,
        phone: household.phone || null,
        active: household.active,
      },
      account: {
        name: req.user.name,
        phone: req.user.phone,
        email: req.user.email || null,
        role: 'resident',
      },
      deposits: {
        count: deposits.length,
        totalKg: round(deposits.reduce((s, d) => s + d.weightKg, 0), 2),
        fields: 'household code, weight (kg), batch ID, timestamp, verification and contamination flags',
      },
      listingsCount,
      ordersCount,
    },
    onDeletion: [
      'Your name, phone number, email, delivery/profile data and household contact details are overwritten with anonymised placeholders.',
      'Your login is disabled and all sessions are revoked.',
      'Any open listings are removed and their unreserved stock returns to society inventory.',
      'Non-identifying deposit weight totals and batch history are kept under your pseudonymous household code for traceability and impact reporting.',
      'Past orders are kept for seller records and dispute handling without your personal contact details on new orders.',
    ],
  });
}));

router.post('/privacy/delete', asyncHandler(async (req, res) => {
  if (req.body?.confirm !== true) throw new HttpError(422, 'Confirm the deletion request to continue');
  const { household, society } = await getResidentContext(req);

  const listings = await Listing.find({ sellerId: req.user._id, sellerType: 'resident', status: { $in: ['active', 'pending_approval', 'paused'] } });
  for (const listing of listings) {
    const release = Number(listing.availableKg || 0);
    if (release > 0) {
      await Batch.updateOne({ societyId: society._id, batchId: listing.batchId }, { $inc: { unlistedKg: release } });
    }
    listing.availableKg = 0;
    listing.status = 'removed';
    listing.removedReason = 'Seller account deleted at resident request';
    await listing.save();
  }

  const user = await User.findById(req.user._id);
  user.name = 'Deleted household';
  user.email = undefined;
  user.phone = `deleted-${household._id}`;
  user.passwordHash = `disabled-${crypto.randomBytes(32).toString('hex')}`;
  user.active = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.addresses = [];
  user.organisation = '';
  user.anonymisedAt = new Date();
  await user.save();

  household.residentName = 'Deleted household';
  household.phone = null;
  household.active = false;
  await household.save();

  await RefreshSession.deleteMany({ userId: user._id });
  await writeAudit({
    req,
    actor: user,
    actorName: 'Resident (anonymised)',
    action: 'privacy.delete',
    targetType: 'Household',
    targetId: household._id,
    details: { householdCode: household.code, listingsRemoved: listings.length },
  });
  res.json({ ok: true, message: 'Personal fields were anonymised. Non-identifying weight totals were kept.' });
}));

export default router;
