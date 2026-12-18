import express from 'express';
import { z } from 'zod';
import {
  Batch,
  Cart,
  Deposit,
  Household,
  Listing,
  Order,
  Review,
  Society,
  User,
  Wishlist,
} from '../models.js';
import { authRequired, requireRole } from '../middleware.js';
import { HttpError, asyncHandler, isValidId, round, validatePhoto } from '../utils.js';
import {
  getSettings,
  nextSequence,
  notifyRole,
  notifyUser,
  writeAudit,
} from '../services/core.js';
import {
  computeQuality,
  computeShareBack,
  generateIntendedUse,
  getDepositStats,
  isBatchListable,
} from '../services/estimates.js';
import {
  getActiveListings,
  hydrateCart,
  listingDTO,
  ratingMapForSellers,
  serializeOrderWithReview,
} from '../services/marketplace.js';

const shopRouter = express.Router();
const cartRouter = express.Router();
const wishlistRouter = express.Router();
const ordersRouter = express.Router();

/* ============================== Helpers ================================ */

function validatePhotosInput(photos) {
  if (photos === undefined) return undefined;
  if (!Array.isArray(photos)) throw new HttpError(422, 'Photos must be an array');
  if (photos.length > 4) throw new HttpError(422, 'A listing can have at most 4 photos');
  return photos.map(validatePhoto);
}

async function manageDTOs(listings, viewer) {
  if (!listings.length) return [];
  const batches = await Batch.find({ batchId: { $in: [...new Set(listings.map((l) => l.batchId))] } }).lean();
  const batchMap = new Map(batches.map((b) => [b.batchId, b]));
  const societies = await Society.find({ _id: { $in: [...new Set(listings.map((l) => String(l.societyId)))] } }).lean();
  const societyMap = new Map(societies.map((s) => [String(s._id), s]));
  const ratings = await ratingMapForSellers(listings.map((l) => l.sellerId));
  const out = [];
  for (const l of listings) {
    const batch = batchMap.get(l.batchId);
    const society = societyMap.get(String(l.societyId));
    const dto = await listingDTO(l, { batch, society, rating: ratings.get(String(l.sellerId)), viewer });
    dto.batch = batch
      ? { batchId: batch.batchId, stage: batch.harvest ? 'Harvested' : batch.stage, peakTemperature: batch.peakTemperature, intendedUse: l.intendedUse }
      : null;
    dto.rejectionReason = l.rejectionReason || '';
    dto.removedReason = l.removedReason || '';
    out.push(dto);
  }
  return out;
}

async function residentShareBackState(residentUser, society, batch) {
  const household = await Household.findOne({ userId: residentUser._id, societyId: society._id, active: true }).lean();
  if (!household) return { household: null, allocationKg: 0, usedKg: 0, remainingKg: 0 };
  const deposits = await Deposit.find({ societyId: society._id, batchId: batch.batchId, status: { $in: ['verified', 'flagged'] } }).select('householdId weightKg').lean();
  const totalVerified = deposits.reduce((s, d) => s + d.weightKg, 0);
  const ownVerified = deposits.filter((d) => String(d.householdId) === String(household._id)).reduce((s, d) => s + d.weightKg, 0);
  const allocationKg = computeShareBack(society, batch, ownVerified, totalVerified);
  const listings = await Listing.find({ sellerId: residentUser._id, sellerType: 'resident', batchId: batch.batchId }).lean();
  const usedKg = round(
    listings.reduce((s, l) => {
      if (['active', 'paused', 'pending_approval'].includes(l.status)) return s + l.quantityKg;
      return s + (l.reservedKg || 0) + (l.soldKg || 0);
    }, 0),
    2
  );
  return { household, allocationKg, usedKg, remainingKg: Math.max(0, round(allocationKg - usedKg, 2)), ownVerifiedKg: ownVerified, totalVerifiedKg: totalVerified };
}

async function loadListingWithContext(id) {
  if (!isValidId(id)) throw new HttpError(404, 'Listing not found');
  const listing = await Listing.findById(id);
  if (!listing) throw new HttpError(404, 'Listing not found');
  const batch = await Batch.findOne({ societyId: listing.societyId, batchId: listing.batchId });
  const society = await Society.findById(listing.societyId);
  return { listing, batch, society };
}

function canManageListing(user, listing) {
  if (user.role === 'society_admin') return String(listing.societyId) === String(user.societyId);
  if (user.role === 'resident') return listing.sellerType === 'resident' && String(listing.sellerId) === String(user._id);
  return false;
}

async function releaseStockToBatch(batchId, societyId, kg) {
  if (!(kg > 0)) return;
  await Batch.updateOne({ societyId, batchId }, { $inc: { unlistedKg: round(kg, 4) } });
}

/* ============================ Shop browsing ============================ */

shopRouter.get('/listings', authRequired, requireRole('resident', 'buyer'), asyncHandler(async (req, res) => {
  const settings = await getSettings();
  let listings = await getActiveListings({ viewer: req.user, settings });
  const q = String(req.query.search || req.query.q || '').trim().toLowerCase();
  if (q) {
    listings = listings.filter((l) =>
      [l.title, l.description, l.batchId, l.sellerName, l.society?.name, l.society?.area, l.society?.city]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }
  if (req.query.maturity) {
    const m = String(req.query.maturity).toLowerCase();
    listings = listings.filter((l) => l.maturityLabel.toLowerCase() === m);
  }
  if (req.query.minQuantity) listings = listings.filter((l) => l.availableKg >= Number(req.query.minQuantity));
  if (req.query.minPrice) listings = listings.filter((l) => l.pricePerKg >= Number(req.query.minPrice));
  if (req.query.maxPrice) listings = listings.filter((l) => l.pricePerKg <= Number(req.query.maxPrice));
  if (req.query.societyId) listings = listings.filter((l) => l.societyId === String(req.query.societyId));
  const buyerHasLocation = listings.some((l) => l.distanceKm != null) || (req.user.addresses || []).some((a) => a.lat != null && a.lng != null);
  if (req.query.maxDistance && buyerHasLocation) {
    listings = listings.filter((l) => l.distanceKm != null && l.distanceKm <= Number(req.query.maxDistance));
  }
  const sort = String(req.query.sort || 'newest');
  const num = (v) => (v == null ? Number.POSITIVE_INFINITY : v);
  if (sort === 'price_asc') listings.sort((a, b) => a.pricePerKg - b.pricePerKg);
  else if (sort === 'price_desc') listings.sort((a, b) => b.pricePerKg - a.pricePerKg);
  else if (sort === 'rating') listings.sort((a, b) => b.sellerRating.avg - a.sellerRating.avg || b.sellerRating.count - a.sellerRating.count);
  else if (sort === 'available') listings.sort((a, b) => b.availableKg - a.availableKg);
  else if (sort === 'distance' && buyerHasLocation) listings.sort((a, b) => num(a.distanceKm) - num(b.distanceKm));
  else listings.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  const societies = await Society.find({ status: 'Active' }).select('name area city').lean();
  res.json({
    listings,
    buyerLocationKnown: buyerHasLocation,
    societies: societies.map((s) => ({ id: String(s._id), name: s.name, area: s.area, city: s.city })),
    count: listings.length,
  });
}));

shopRouter.get('/listings/manage', authRequired, requireRole('resident', 'society_admin'), asyncHandler(async (req, res) => {
  const query = req.user.role === 'society_admin'
    ? { societyId: req.user.societyId }
    : { sellerId: req.user._id, sellerType: 'resident' };
  const listings = await Listing.find(query).sort({ createdAt: -1 }).lean();
  res.json({ listings: await manageDTOs(listings, req.user) });
}));

shopRouter.get('/listings/:id', authRequired, requireRole('resident', 'buyer'), asyncHandler(async (req, res) => {
  const { listing, batch, society } = await loadListingWithContext(req.params.id);
  const settings = await getSettings();
  if (listing.status !== 'active' || !batch || !society || !isBatchListable(batch, settings)) {
    throw new HttpError(404, 'This listing is not available');
  }
  const ratings = await ratingMapForSellers([listing.sellerId]);
  const wishlist = await Wishlist.findOne({ userId: req.user._id }).lean();
  const dto = await listingDTO(listing.toObject(), {
    batch: batch.toObject(),
    society: society.toObject(),
    rating: ratings.get(String(listing.sellerId)),
    viewer: req.user,
    wishlistIds: wishlist?.listingIds || [],
    detail: true,
  });
  // Seller-approved reviews are included in the listing page; ratings are calculated from non-hidden reviews only.
  res.json({ listing: dto });
}));

const listingCreateSchema = z.object({
  batchId: z.string().min(3),
  title: z.string().trim().min(3, 'Title is required').max(100),
  description: z.string().trim().max(1000).optional().default(''),
  quantityKg: z.number().positive('Quantity must be greater than 0').max(5000),
  pricePerKg: z.number().min(1, 'Price must be at least ₹1/kg').max(500, 'Price cannot exceed ₹500/kg'),
  photos: z.array(z.any()).optional(),
});

shopRouter.post('/listings', authRequired, requireRole('resident', 'society_admin'), asyncHandler(async (req, res) => {
  const parsed = listingCreateSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid listing');
  const body = parsed.data;
  const photos = validatePhotosInput(body.photos) || [];
  const settings = await getSettings();
  const society = await Society.findById(req.user.societyId);
  const batch = await Batch.findOne({ societyId: req.user.societyId, batchId: body.batchId });
  if (!batch) throw new HttpError(404, 'Batch not found in your society');
  if (!isBatchListable(batch, settings)) {
    throw new HttpError(409, 'Only fully cured, inspected and operator-approved batches that have been harvested can be listed');
  }
  const quantityKg = round(body.quantityKg, 2);

  let status = 'active';
  let sellerName = `${society.name} store`;
  if (req.user.role === 'resident') {
    if (Number(society.shareBackPercent || 0) <= 0) throw new HttpError(409, 'Share-back is off for this society, so residents cannot list compost yet');
    const state = await residentShareBackState(req.user, society, batch);
    if (!state.household) throw new HttpError(403, 'No active household is linked to this account');
    if (quantityKg > state.remainingKg + 0.0001) {
      throw new HttpError(422, `Quantity exceeds your remaining share-back allocation of ${state.remainingKg} kg`);
    }
    status = 'pending_approval';
    sellerName = `Verified resident seller · ${state.household.code}`;
    if (!body.description) body.description = 'Surplus share-back compost from a verified household. Goes live only after Society Administrator approval.';
  } else {
    if (quantityKg > (batch.unlistedKg || 0) + 0.0001) {
      throw new HttpError(422, `Quantity exceeds unlisted packaged stock of ${round(batch.unlistedKg, 2)} kg`);
    }
  }

  // Atomically move stock from batch unlisted stock into this listing.
  const moved = await Batch.findOneAndUpdate(
    { _id: batch._id, unlistedKg: { $gte: quantityKg } },
    { $inc: { unlistedKg: -quantityKg } },
    { new: true }
  );
  if (!moved) throw new HttpError(409, `Not enough unlisted packaged stock. Available: ${round(batch.unlistedKg, 2)} kg`);

  let listing;
  try {
    const stats = await getDepositStats(batch.societyId, batch.batchId);
    const quality = computeQuality(batch.toObject(), { settings, contaminationRatio: stats.contaminationRatio });
    const intended = generateIntendedUse(batch.toObject(), settings);
    listing = await Listing.create({
      societyId: society._id,
      batchId: batch.batchId,
      sellerId: req.user._id,
      sellerType: req.user.role === 'society_admin' ? 'society' : 'resident',
      sellerName,
      title: body.title,
      description: body.description || '',
      pricePerKg: round(body.pricePerKg, 2),
      quantityKg,
      availableKg: quantityKg,
      status,
      photos,
      intendedUse: intended.label,
      qualitySummary: quality.qualitySummary,
      maturityLabel: quality.maturityLabel,
      qualityScore: quality.score,
      passportToken: batch.passportToken,
      approvedBy: status === 'active' ? req.user._id : null,
      approvedAt: status === 'active' ? new Date() : null,
      publishedAt: status === 'active' ? new Date() : null,
    });
  } catch (err) {
    await releaseStockToBatch(batch.batchId, batch.societyId, quantityKg);
    throw err;
  }

  await writeAudit({
    req,
    action: 'listing.create',
    targetType: 'Listing',
    targetId: listing._id,
    details: { batchId: batch.batchId, quantityKg, pricePerKg: listing.pricePerKg, status },
  });
  if (status === 'pending_approval') {
    await notifyRole(society._id, ['society_admin'], {
      type: 'approval',
      title: 'Resident listing awaiting approval',
      body: `${listing.sellerName} listed ${quantityKg} kg from batch ${batch.batchId}.`,
      link: '/app/residents',
    });
  }
  const dtoList = await manageDTOs([listing.toObject()], req.user);
  res.status(201).json({ listing: dtoList[0] });
}));

const listingUpdateSchema = z.object({
  title: z.string().trim().min(3).max(100).optional(),
  description: z.string().trim().max(1000).optional(),
  pricePerKg: z.number().min(1).max(500).optional(),
  quantityKg: z.number().positive().max(5000).optional(),
  photos: z.array(z.any()).optional(),
});

shopRouter.put('/listings/:id', authRequired, requireRole('resident', 'society_admin'), asyncHandler(async (req, res) => {
  const parsed = listingUpdateSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid listing update');
  const body = parsed.data;
  const { listing, batch, society } = await loadListingWithContext(req.params.id);
  if (!canManageListing(req.user, listing)) throw new HttpError(403, 'You cannot edit this listing');
  if (['removed', 'rejected'].includes(listing.status)) throw new HttpError(409, 'Removed or rejected listings cannot be edited');

  const photos = validatePhotosInput(body.photos);

  if (body.quantityKg !== undefined) {
    const newQty = round(body.quantityKg, 2);
    if (listing.status === 'paused') throw new HttpError(409, 'Resume the listing before changing its quantity');
    const currentAllocated = round(listing.availableKg + listing.reservedKg + listing.soldKg, 2);
    const delta = round(newQty - currentAllocated, 2);
    if (delta > 0) {
      if (req.user.role === 'resident') {
        const state = await residentShareBackState(req.user, society, batch);
        const totalAllocation = state.allocationKg;
        if (newQty > totalAllocation - state.usedKg + currentAllocated + 0.0001) {
          throw new HttpError(422, `Quantity exceeds your share-back allocation of ${totalAllocation} kg`);
        }
      }
      const moved = await Batch.findOneAndUpdate(
        { _id: batch._id, unlistedKg: { $gte: delta } },
        { $inc: { unlistedKg: -delta } },
        { new: true }
      );
      if (!moved) throw new HttpError(409, 'Not enough unlisted stock to increase this listing');
      listing.availableKg = round(listing.availableKg + delta, 2);
      listing.quantityKg = newQty;
    } else if (delta < 0) {
      const reduce = -delta;
      if (reduce > listing.availableKg + 0.0001) {
        throw new HttpError(422, `Quantity cannot be reduced below reserved and sold stock (${round(listing.reservedKg + listing.soldKg, 2)} kg)`);
      }
      await Batch.updateOne({ _id: batch._id }, { $inc: { unlistedKg: reduce } });
      listing.availableKg = round(listing.availableKg - reduce, 2);
      listing.quantityKg = newQty;
    }
  }
  if (body.title !== undefined) listing.title = body.title;
  if (body.description !== undefined) listing.description = body.description;
  if (body.pricePerKg !== undefined) listing.pricePerKg = round(body.pricePerKg, 2);
  if (photos !== undefined) listing.photos = photos;
  await listing.save();

  await writeAudit({
    req,
    action: 'listing.update',
    targetType: 'Listing',
    targetId: listing._id,
    details: { pricePerKg: listing.pricePerKg, quantityKg: listing.quantityKg },
  });
  const dtoList = await manageDTOs([listing.toObject()], req.user);
  res.json({ listing: dtoList[0] });
}));

shopRouter.post('/listings/:id/pause', authRequired, requireRole('resident', 'society_admin'), asyncHandler(async (req, res) => {
  const { listing, batch } = await loadListingWithContext(req.params.id);
  if (!canManageListing(req.user, listing)) throw new HttpError(403, 'You cannot manage this listing');
  if (listing.status !== 'active') throw new HttpError(409, 'Only active listings can be paused');
  const release = round(listing.availableKg, 2);
  await releaseStockToBatch(listing.batchId, listing.societyId, release);
  listing.availableKg = 0;
  listing.status = 'paused';
  await listing.save();
  await writeAudit({ req, action: 'listing.pause', targetType: 'Listing', targetId: listing._id, details: { releasedKg: release } });
  const dtoList = await manageDTOs([listing.toObject()], req.user);
  res.json({ listing: dtoList[0] });
}));

shopRouter.post('/listings/:id/resume', authRequired, requireRole('resident', 'society_admin'), asyncHandler(async (req, res) => {
  const { listing, batch } = await loadListingWithContext(req.params.id);
  if (!canManageListing(req.user, listing)) throw new HttpError(403, 'You cannot manage this listing');
  if (listing.status !== 'paused') throw new HttpError(409, 'Only paused listings can be resumed');
  const settings = await getSettings();
  if (!isBatchListable(batch, settings)) throw new HttpError(409, 'This batch is not currently listable');
  const move = Math.max(0, round(listing.quantityKg - listing.reservedKg - listing.soldKg, 2));
  if (move > (batch.unlistedKg || 0) + 0.0001) {
    throw new HttpError(409, `Not enough unlisted stock to resume this listing (needs ${move} kg, ${round(batch.unlistedKg, 2)} kg available)`);
  }
  const moved = await Batch.findOneAndUpdate(
    { _id: batch._id, unlistedKg: { $gte: move } },
    { $inc: { unlistedKg: -move } },
    { new: true }
  );
  if (!moved) throw new HttpError(409, 'Not enough unlisted stock to resume this listing');
  listing.availableKg = move;
  listing.status = 'active';
  if (!listing.publishedAt) listing.publishedAt = new Date();
  await listing.save();
  await writeAudit({ req, action: 'listing.resume', targetType: 'Listing', targetId: listing._id, details: { movedKg: move } });
  const dtoList = await manageDTOs([listing.toObject()], req.user);
  res.json({ listing: dtoList[0] });
}));

shopRouter.delete('/listings/:id', authRequired, requireRole('resident', 'society_admin'), asyncHandler(async (req, res) => {
  const { listing } = await loadListingWithContext(req.params.id);
  if (!canManageListing(req.user, listing)) throw new HttpError(403, 'You cannot manage this listing');
  if (listing.status === 'removed') throw new HttpError(409, 'Listing is already removed');
  const release = round(listing.availableKg, 2);
  await releaseStockToBatch(listing.batchId, listing.societyId, release);
  listing.availableKg = 0;
  listing.status = 'removed';
  listing.removedReason = String(req.body?.reason || 'Removed by seller').slice(0, 300);
  await listing.save();
  await writeAudit({ req, action: 'listing.remove', targetType: 'Listing', targetId: listing._id, details: { releasedKg: release } });
  res.json({ ok: true, releasedKg: release });
}));

shopRouter.post('/listings/:id/approve', authRequired, requireRole('society_admin'), asyncHandler(async (req, res) => {
  const { listing, batch } = await loadListingWithContext(req.params.id);
  if (String(listing.societyId) !== String(req.user.societyId)) throw new HttpError(404, 'Listing not found');
  if (listing.status !== 'pending_approval') throw new HttpError(409, 'This listing is not waiting for approval');
  const settings = await getSettings();
  if (!isBatchListable(batch, settings)) throw new HttpError(409, 'Batch is not listable');
  listing.status = 'active';
  listing.approvedBy = req.user._id;
  listing.approvedAt = new Date();
  listing.publishedAt = new Date();
  listing.rejectionReason = '';
  await listing.save();
  await writeAudit({ req, action: 'listing.approve', targetType: 'Listing', targetId: listing._id, details: { sellerName: listing.sellerName } });
  await notifyUser({
    userId: listing.sellerId,
    societyId: listing.societyId,
    type: 'approval',
    title: 'Your listing is live',
    body: `${listing.title} (${listing.availableKg} kg) was approved by the Society Administrator.`,
    link: '/app/shop?view=my-listings',
  });
  const dtoList = await manageDTOs([listing.toObject()], req.user);
  res.json({ listing: dtoList[0] });
}));

shopRouter.post('/listings/:id/reject', authRequired, requireRole('society_admin'), asyncHandler(async (req, res) => {
  const { listing } = await loadListingWithContext(req.params.id);
  if (String(listing.societyId) !== String(req.user.societyId)) throw new HttpError(404, 'Listing not found');
  if (listing.status !== 'pending_approval') throw new HttpError(409, 'This listing is not waiting for approval');
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 3) throw new HttpError(422, 'Give a short reason so the resident can fix the listing');
  const release = round(listing.availableKg, 2);
  await releaseStockToBatch(listing.batchId, listing.societyId, release);
  listing.availableKg = 0;
  listing.status = 'rejected';
  listing.rejectionReason = reason.slice(0, 300);
  await listing.save();
  await writeAudit({ req, action: 'listing.reject', targetType: 'Listing', targetId: listing._id, details: { reason, releasedKg: release } });
  await notifyUser({
    userId: listing.sellerId,
    societyId: listing.societyId,
    type: 'approval',
    title: 'Your listing was not approved',
    body: `Reason: ${listing.rejectionReason}`,
    link: '/app/shop?view=my-listings',
  });
  const dtoList = await manageDTOs([listing.toObject()], req.user);
  res.json({ listing: dtoList[0] });
}));

/* ================================= Cart ================================ */

cartRouter.use(authRequired, requireRole('resident', 'buyer'));

cartRouter.get('/', asyncHandler(async (req, res) => {
  res.json(await hydrateCart(req.user));
}));

cartRouter.post('/items', asyncHandler(async (req, res) => {
  const listingId = String(req.body?.listingId || '');
  const qty = Number(req.body?.quantityKg);
  if (!isValidId(listingId)) throw new HttpError(404, 'Listing not found');
  if (!Number.isFinite(qty) || qty <= 0) throw new HttpError(422, 'Quantity must be greater than 0');
  const { listing, batch } = await loadListingWithContext(listingId);
  const settings = await getSettings();
  if (listing.status !== 'active' || !batch || !isBatchListable(batch, settings)) throw new HttpError(409, 'Listing is not available');
  if (String(listing.sellerId) === String(req.user._id)) throw new HttpError(403, 'You cannot buy your own listing');
  const cart = (await Cart.findOne({ userId: req.user._id })) || new Cart({ userId: req.user._id, items: [] });
  const existing = cart.items.find((i) => String(i.listingId) === listingId);
  const newQty = round((existing?.quantityKg || 0) + qty, 2);
  if (newQty > listing.availableKg + 0.0001) {
    throw new HttpError(409, `Only ${listing.availableKg} kg is unreserved on this listing`);
  }
  if (existing) existing.quantityKg = newQty;
  else cart.items.push({ listingId: listing._id, quantityKg: round(qty, 2) });
  await cart.save();
  res.json(await hydrateCart(req.user));
}));

cartRouter.patch('/items/:listingId', asyncHandler(async (req, res) => {
  const listingId = String(req.params.listingId);
  const qty = Number(req.body?.quantityKg);
  if (!isValidId(listingId)) throw new HttpError(404, 'Listing not found');
  if (!Number.isFinite(qty) || qty <= 0) throw new HttpError(422, 'Quantity must be greater than 0');
  const { listing, batch } = await loadListingWithContext(listingId);
  const settings = await getSettings();
  if (listing.status !== 'active' || !batch || !isBatchListable(batch, settings)) throw new HttpError(409, 'Listing is not available');
  if (String(listing.sellerId) === String(req.user._id)) throw new HttpError(403, 'You cannot buy your own listing');
  if (qty > listing.availableKg + 0.0001) throw new HttpError(409, `Only ${listing.availableKg} kg is unreserved on this listing`);
  const cart = await Cart.findOne({ userId: req.user._id });
  const item = cart?.items.find((i) => String(i.listingId) === listingId);
  if (!item) throw new HttpError(404, 'Item is not in your cart');
  item.quantityKg = round(qty, 2);
  await cart.save();
  res.json(await hydrateCart(req.user));
}));

cartRouter.delete('/items/:listingId', asyncHandler(async (req, res) => {
  await Cart.updateOne({ userId: req.user._id }, { $pull: { items: { listingId: req.params.listingId } } });
  res.json(await hydrateCart(req.user));
}));

cartRouter.delete('/', asyncHandler(async (req, res) => {
  await Cart.updateOne({ userId: req.user._id }, { $set: { items: [] } });
  res.json(await hydrateCart(req.user));
}));

/* =============================== Wishlist ============================== */

wishlistRouter.use(authRequired, requireRole('resident', 'buyer'));

wishlistRouter.get('/', asyncHandler(async (req, res) => {
  const wl = await Wishlist.findOne({ userId: req.user._id }).lean();
  const ids = (wl?.listingIds || []).map(String);
  const all = await getActiveListings({ viewer: req.user });
  res.json({ listings: all.filter((l) => ids.includes(l.id)), wishlistIds: ids });
}));

wishlistRouter.post('/:listingId', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.listingId)) throw new HttpError(404, 'Listing not found');
  const listing = await Listing.findById(req.params.listingId).lean();
  if (!listing || listing.status !== 'active') throw new HttpError(404, 'Listing not found');
  await Wishlist.findOneAndUpdate({ userId: req.user._id }, { $addToSet: { listingIds: listing._id } }, { upsert: true, new: true });
  const wl = await Wishlist.findOne({ userId: req.user._id }).lean();
  res.json({ wishlistIds: (wl?.listingIds || []).map(String) });
}));

wishlistRouter.delete('/:listingId', asyncHandler(async (req, res) => {
  await Wishlist.updateOne({ userId: req.user._id }, { $pull: { listingIds: req.params.listingId } });
  const wl = await Wishlist.findOne({ userId: req.user._id }).lean();
  res.json({ wishlistIds: (wl?.listingIds || []).map(String) });
}));

/* ================================ Orders =============================== */

ordersRouter.use(authRequired, requireRole('resident', 'buyer', 'society_admin', 'platform_admin'));

function canManageOrder(user, order) {
  if (String(order.sellerId) === String(user._id)) return true;
  return user.role === 'society_admin' && String(order.societyId) === String(user.societyId);
}

function canViewOrder(user, order) {
  if (user.role === 'platform_admin') return true;
  if (String(order.buyerId) === String(user._id) || String(order.sellerId) === String(user._id)) return true;
  return user.role === 'society_admin' && String(order.societyId) === String(user.societyId);
}

async function notifyOrderStatus(order, status, note = '') {
  const buyerLink = '/app/orders';
  const sellerLink = order.sellerType === 'resident' ? '/app/shop?view=orders' : '/app/orders';
  const title = `Order ${order.orderNo} is now ${status}`;
  const body = `${order.items.map((i) => `${i.quantityKg} kg ${i.title}`).join(', ')}${note ? ` — ${note}` : ''}`;
  await notifyUser({ userId: order.buyerId, societyId: order.societyId, type: 'order', title, body, link: buyerLink });
  await notifyUser({ userId: order.sellerId, societyId: order.societyId, type: 'order', title, body, link: sellerLink });
}

async function attachReviewAndPhone(orders, viewer) {
  const ids = orders.map((o) => (o.toObject ? o._id : o.id));
  const reviews = await Review.find({ orderId: { $in: ids } }).lean();
  const reviewMap = new Map(reviews.map((r) => [String(r.orderId), r]));
  const buyerIds = [...new Set(orders.map((o) => String(o.buyerId)))];
  const buyers = await User.find({ _id: { $in: buyerIds } }).select('phone').lean();
  const phoneMap = new Map(buyers.map((b) => [String(b._id), b.phone]));
  return orders.map((raw) => {
    const o = raw.toObject ? raw.toObject() : raw;
    const dto = {
      id: String(o._id),
      orderNo: o.orderNo,
      societyId: String(o.societyId),
      buyerId: String(o.buyerId),
      buyerName: o.buyerName,
      sellerId: String(o.sellerId),
      sellerType: o.sellerType,
      sellerName: o.sellerName,
      items: o.items,
      subtotal: o.subtotal,
      totalAmount: o.totalAmount,
      status: o.status,
      paymentMethod: o.paymentMethod,
      paymentStatus: o.paymentStatus,
      deliveryMethod: o.deliveryMethod,
      deliveryAddress: o.deliveryAddress || null,
      timeline: o.timeline || [],
      cancelReason: o.cancelReason || '',
      disputed: Boolean(o.disputed),
      disputeNote: o.disputeNote || '',
      seededDemo: Boolean(o.seededDemo),
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
    };
    const r = reviewMap.get(dto.id);
    dto.review = r ? { id: String(r._id), rating: r.rating, comment: r.comment, hidden: r.hidden, seededDemo: Boolean(r.seededDemo), createdAt: r.createdAt } : null;
    dto.canReview = Boolean(dto.status === 'Delivered' && String(dto.buyerId) === String(viewer._id) && !r);
    dto.canManage = canManageOrder(viewer, o);
    const isBuyer = String(o.buyerId) === String(viewer._id);
    if (!isBuyer && (dto.canManage || viewer.role === 'society_admin' || viewer.role === 'platform_admin')) {
      dto.buyerPhone = phoneMap.get(String(o.buyerId)) || '';
    }
    return dto;
  });
}

ordersRouter.get('/', asyncHandler(async (req, res) => {
  const user = req.user;
  let query = {};
  if (user.role === 'platform_admin') query = {};
  else if (user.role === 'society_admin') query = { societyId: user.societyId };
  else query = { $or: [{ buyerId: user._id }, { sellerId: user._id }] };
  if (req.query.status) query.status = String(req.query.status);
  const orders = await Order.find(query).sort({ createdAt: -1 }).limit(300);
  const dtos = await attachReviewAndPhone(orders, user);
  let filtered = dtos;
  const q = String(req.query.q || '').trim().toLowerCase();
  if (q) {
    filtered = filtered.filter((o) =>
      [o.orderNo, o.buyerName, o.sellerName, ...o.items.map((i) => i.title)].some((v) => String(v).toLowerCase().includes(q))
    );
  }
  res.json({
    orders: filtered,
    counts: {
      open: dtos.filter((o) => ['Requested', 'Confirmed', 'Dispatched'].includes(o.status)).length,
      history: dtos.filter((o) => ['Delivered', 'Cancelled'].includes(o.status)).length,
      purchases: dtos.filter((o) => o.buyerId === String(user._id)).length,
      sales: dtos.filter((o) => o.sellerId === String(user._id)).length,
    },
  });
}));

ordersRouter.get('/:id', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Order not found');
  const order = await Order.findById(req.params.id);
  if (!order || !canViewOrder(req.user, order)) throw new HttpError(404, 'Order not found');
  const [dto] = await attachReviewAndPhone([order], req.user);
  res.json({ order: dto });
}));

ordersRouter.post('/checkout', requireRole('resident', 'buyer'), asyncHandler(async (req, res) => {
  const cart = await hydrateCart(req.user);
  if (!cart.items.length) throw new HttpError(422, 'Your cart is empty');
  const invalid = cart.items.find((i) => i.issue);
  if (invalid) throw new HttpError(409, `${invalid.title}: ${invalid.issue}. Update your cart and try again.`);
  const deliveryMethod = req.body?.deliveryMethod === 'pickup' ? 'pickup' : 'delivery';
  let deliveryAddress = null;
  if (deliveryMethod === 'delivery') {
    const addr = req.body?.deliveryAddress;
    if (!addr || !String(addr.line1 || '').trim() || !String(addr.city || '').trim()) {
      throw new HttpError(422, 'A delivery address with line and city is required, or choose pickup');
    }
    deliveryAddress = {
      label: String(addr.label || 'Delivery address').slice(0, 60),
      line1: String(addr.line1).slice(0, 160),
      line2: String(addr.line2 || '').slice(0, 160),
      city: String(addr.city).slice(0, 80),
      state: String(addr.state || '').slice(0, 80),
      pincode: String(addr.pincode || '').slice(0, 12),
    };
  }

  // Group by seller (and society) so a cart splits into one order per seller.
  const groups = new Map();
  for (const item of cart.items) {
    const key = `${item.sellerId}:${item.societyId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  const buyerName = req.user.organisation || req.user.name;
  const created = [];
  for (const items of groups.values()) {
    const first = items[0];
    const seq = await nextSequence('order');
    const orderNo = `ORD-${1000 + seq}`;
    const subtotal = round(items.reduce((s, i) => s + i.lineTotal, 0), 2);
    const order = await Order.create({
      orderNo,
      societyId: first.societyId,
      buyerId: req.user._id,
      buyerName,
      sellerId: first.sellerId,
      sellerType: first.sellerType,
      sellerName: first.sellerName,
      items: items.map((i) => ({
        listingId: i.listingId,
        batchId: i.batchId,
        title: i.title,
        quantityKg: i.quantityKg,
        pricePerKg: i.pricePerKg,
        lineTotal: i.lineTotal,
        photo: i.photo || '',
      })),
      subtotal,
      totalAmount: subtotal,
      status: 'Requested',
      paymentMethod: 'cash_on_delivery',
      paymentStatus: 'pending',
      deliveryMethod,
      deliveryAddress,
      timeline: [
        {
          status: 'Requested',
          at: new Date(),
          by: req.user._id,
          byName: buyerName,
          note: 'Order placed. Stock is reserved only when the seller confirms.',
        },
      ],
    });
    created.push(order);
    await writeAudit({
      req,
      action: 'order.create',
      targetType: 'Order',
      targetId: order._id,
      societyId: order.societyId,
      details: { orderNo, totalAmount: subtotal, items: items.length },
    });
    await notifyUser({
      userId: order.sellerId,
      societyId: order.societyId,
      type: 'order',
      title: `New order ${orderNo}`,
      body: `${buyerName} requested ${items.map((i) => `${i.quantityKg} kg ${i.title}`).join(', ')}. Confirm to reserve stock.`,
      link: order.sellerType === 'resident' ? '/app/shop?view=orders' : '/app/orders',
    });
    await notifyUser({
      userId: req.user._id,
      societyId: order.societyId,
      type: 'order',
      title: `Order ${orderNo} placed`,
      body: `Requested from ${order.sellerName}. You will be notified on every status change.`,
      link: '/app/orders',
    });
  }
  await Cart.updateOne({ userId: req.user._id }, { $set: { items: [] } });
  const dtos = await attachReviewAndPhone(created, req.user);
  res.status(201).json({ orders: dtos });
}));

async function transitionOrder(req, res, targetStatus) {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Order not found');
  const order = await Order.findById(req.params.id);
  if (!order) throw new HttpError(404, 'Order not found');
  const user = req.user;
  const isBuyer = String(order.buyerId) === String(user._id);
  const manager = canManageOrder(user, order);
  const note = String(req.body?.note || '').slice(0, 300);
  const now = new Date();

  if (targetStatus === 'Confirmed') {
    if (!manager) throw new HttpError(403, 'Only the seller can confirm this order');
    if (order.status !== 'Requested') throw new HttpError(409, `Only Requested orders can be confirmed (currently ${order.status})`);
    // Atomically reserve each item; if any item is short, roll back the ones already reserved.
    const reserved = [];
    let failure = null;
    for (const item of order.items) {
      const updated = await Listing.findOneAndUpdate(
        { _id: item.listingId, status: 'active', availableKg: { $gte: item.quantityKg } },
        { $inc: { availableKg: -item.quantityKg, reservedKg: item.quantityKg } },
        { new: true }
      );
      if (!updated) {
        const listing = await Listing.findById(item.listingId).lean();
        failure = listing
          ? `Not enough unreserved stock for "${item.title}" (${round(listing.availableKg, 2)} kg available, ${item.quantityKg} kg needed).`
          : `"${item.title}" is no longer available.`;
        break;
      }
      reserved.push(item);
    }
    if (failure) {
      for (const item of reserved) {
        await Listing.updateOne({ _id: item.listingId }, { $inc: { availableKg: item.quantityKg, reservedKg: -item.quantityKg } });
      }
      throw new HttpError(409, failure);
    }
    // Update batch-level aggregates only after every item reserved.
    for (const item of reserved) {
      await Batch.updateOne(
        { societyId: order.societyId, batchId: item.batchId },
        { $inc: { reservedKg: item.quantityKg } }
      );
    }
    order.status = 'Confirmed';
    order.timeline.push({ status: 'Confirmed', at: now, by: user._id, byName: user.name, note: note || 'Stock reserved for this order.' });
    await order.save();
    await notifyOrderStatus(order, 'Confirmed', note);
    await writeAudit({ req, action: 'order.status', targetType: 'Order', targetId: order._id, societyId: order.societyId, details: { orderNo: order.orderNo, from: 'Requested', to: 'Confirmed' } });
    return order;
  }

  if (targetStatus === 'Dispatched') {
    if (!manager) throw new HttpError(403, 'Only the seller can dispatch this order');
    if (order.status !== 'Confirmed') throw new HttpError(409, `Only Confirmed orders can be dispatched (currently ${order.status})`);
    for (const item of order.items) {
      await Listing.updateOne({ _id: item.listingId }, { $inc: { reservedKg: -item.quantityKg, soldKg: item.quantityKg } });
      await Batch.updateOne(
        { societyId: order.societyId, batchId: item.batchId },
        { $inc: { reservedKg: -item.quantityKg, soldKg: item.quantityKg } }
      );
    }
    order.status = 'Dispatched';
    order.timeline.push({ status: 'Dispatched', at: now, by: user._id, byName: user.name, note: note || 'Dispatched; stock deducted from inventory.' });
    await order.save();
    await notifyOrderStatus(order, 'Dispatched', note);
    await writeAudit({ req, action: 'order.status', targetType: 'Order', targetId: order._id, societyId: order.societyId, details: { orderNo: order.orderNo, from: 'Confirmed', to: 'Dispatched' } });
    return order;
  }

  if (targetStatus === 'Delivered') {
    if (!manager) throw new HttpError(403, 'Only the seller can mark this order delivered');
    if (order.status !== 'Dispatched') throw new HttpError(409, `Only Dispatched orders can be marked delivered (currently ${order.status})`);
    order.status = 'Delivered';
    order.timeline.push({ status: 'Delivered', at: now, by: user._id, byName: user.name, note: note || 'Delivered to buyer.' });
    await order.save();
    await notifyOrderStatus(order, 'Delivered', note);
    await writeAudit({ req, action: 'order.status', targetType: 'Order', targetId: order._id, societyId: order.societyId, details: { orderNo: order.orderNo, from: 'Dispatched', to: 'Delivered' } });
    return order;
  }

  if (targetStatus === 'Cancelled') {
    if (!manager) {
      if (!(isBuyer && order.status === 'Requested')) {
        throw new HttpError(403, 'Buyers can cancel only while an order is still Requested');
      }
    }
    if (!['Requested', 'Confirmed'].includes(order.status)) {
      throw new HttpError(409, `Orders that are ${order.status} cannot be cancelled`);
    }
    const from = order.status;
    if (order.status === 'Confirmed') {
      for (const item of order.items) {
        const listing = await Listing.findById(item.listingId).lean();
        if (listing && listing.status === 'active') {
          await Listing.updateOne({ _id: item.listingId }, { $inc: { availableKg: item.quantityKg, reservedKg: -item.quantityKg } });
          await Batch.updateOne({ societyId: order.societyId, batchId: item.batchId }, { $inc: { reservedKg: -item.quantityKg } });
        } else {
          // Listing was paused/removed after confirmation: released stock returns to unlisted batch inventory.
          if (listing) await Listing.updateOne({ _id: item.listingId }, { $inc: { reservedKg: -item.quantityKg } });
          await Batch.updateOne({ societyId: order.societyId, batchId: item.batchId }, { $inc: { reservedKg: -item.quantityKg, unlistedKg: item.quantityKg } });
        }
      }
    }
    const reason = note || String(req.body?.reason || '').slice(0, 300);
    order.status = 'Cancelled';
    order.cancelReason = reason;
    order.timeline.push({ status: 'Cancelled', at: now, by: user._id, byName: user.name, note: reason || 'Cancelled.' });
    await order.save();
    await notifyOrderStatus(order, 'Cancelled', reason);
    await writeAudit({ req, action: 'order.status', targetType: 'Order', targetId: order._id, societyId: order.societyId, details: { orderNo: order.orderNo, from, to: 'Cancelled' } });
    return order;
  }

  throw new HttpError(422, 'Unsupported status');
}

for (const [path, status] of [
  ['confirm', 'Confirmed'],
  ['dispatch', 'Dispatched'],
  ['deliver', 'Delivered'],
  ['cancel', 'Cancelled'],
]) {
  ordersRouter.post(`/:id/${path}`, asyncHandler(async (req, res) => {
    const order = await transitionOrder(req, res, status);
    const [dto] = await attachReviewAndPhone([order], req.user);
    res.json({ order: dto });
  }));
}

ordersRouter.post('/:id/payment', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Order not found');
  const order = await Order.findById(req.params.id);
  if (!order) throw new HttpError(404, 'Order not found');
  if (!canManageOrder(req.user, order)) throw new HttpError(403, 'Only the seller can record payment status');
  if (order.status !== 'Delivered') throw new HttpError(409, 'Cash on delivery can be recorded as collected only after delivery');
  if (order.paymentStatus === 'collected') throw new HttpError(409, 'Payment is already recorded as collected');
  order.paymentStatus = 'collected';
  await order.save();
  await writeAudit({ req, action: 'order.payment', targetType: 'Order', targetId: order._id, societyId: order.societyId, details: { orderNo: order.orderNo, paymentStatus: 'collected' } });
  await notifyUser({ userId: order.buyerId, societyId: order.societyId, type: 'order', title: `Payment recorded for ${order.orderNo}`, body: 'Cash on delivery was recorded as collected. No online payment was taken.', link: '/app/orders' });
  const [dto] = await attachReviewAndPhone([order], req.user);
  res.json({ order: dto });
}));

ordersRouter.post('/:id/reorder', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Order not found');
  const order = await Order.findById(req.params.id);
  if (!order) throw new HttpError(404, 'Order not found');
  if (String(order.buyerId) !== String(req.user._id)) throw new HttpError(403, 'Only the buyer can reorder this order');
  const settings = await getSettings();
  const added = [];
  const skipped = [];
  const cart = (await Cart.findOne({ userId: req.user._id })) || new Cart({ userId: req.user._id, items: [] });
  for (const item of order.items) {
    const listing = await Listing.findById(item.listingId).lean();
    const batch = listing ? await Batch.findOne({ societyId: listing.societyId, batchId: listing.batchId }).lean() : null;
    const own = listing && String(listing.sellerId) === String(req.user._id);
    if (!listing || listing.status !== 'active' || !batch || !isBatchListable(batch, settings) || own || listing.availableKg + 0.0001 < item.quantityKg) {
      skipped.push({ title: item.title, reason: !listing ? 'Listing no longer exists' : own ? 'You cannot buy your own listing' : 'Not enough unreserved stock' });
      continue;
    }
    const existing = cart.items.find((i) => String(i.listingId) === String(listing._id));
    const base = existing?.quantityKg || 0;
    const qty = Math.min(item.quantityKg, Math.max(0, listing.availableKg - base));
    if (qty < 0.05) {
      skipped.push({ title: item.title, reason: 'Cart already holds all unreserved stock' });
      continue;
    }
    if (existing) existing.quantityKg = round(base + qty, 2);
    else cart.items.push({ listingId: listing._id, quantityKg: round(qty, 2) });
    added.push({ title: item.title, quantityKg: round(qty, 2) });
  }
  await cart.save();
  res.json({ cart: await hydrateCart(req.user), added, skipped });
}));

ordersRouter.post('/:id/review', asyncHandler(async (req, res) => {
  if (!isValidId(req.params.id)) throw new HttpError(404, 'Order not found');
  const order = await Order.findById(req.params.id);
  if (!order) throw new HttpError(404, 'Order not found');
  if (String(order.buyerId) !== String(req.user._id)) throw new HttpError(403, 'Only the buyer can review this order');
  if (order.status !== 'Delivered') throw new HttpError(409, 'Reviews are allowed only after an order is Delivered');
  const rating = Number(req.body?.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(422, 'Rating must be a whole number from 1 to 5');
  const comment = String(req.body?.comment || '').trim().slice(0, 800);
  const existing = await Review.findOne({ orderId: order._id });
  if (existing) throw new HttpError(409, 'This order already has a review. Only one review is allowed per delivered order.');
  const first = order.items[0];
  let review;
  try {
    review = await Review.create({
      orderId: order._id,
      listingId: first.listingId,
      batchId: first.batchId,
      societyId: order.societyId,
      buyerId: req.user._id,
      sellerId: order.sellerId,
      rating,
      comment,
    });
  } catch (err) {
    if (err?.code === 11000) throw new HttpError(409, 'This order already has a review.');
    throw err;
  }
  await writeAudit({ req, action: 'review.create', targetType: 'Review', targetId: review._id, details: { orderNo: order.orderNo, rating } });
  await notifyUser({
    userId: order.sellerId,
    societyId: order.societyId,
    type: 'review',
    title: `New ${rating}-star review on ${order.orderNo}`,
    body: comment || 'No comment left.',
    link: order.sellerType === 'resident' ? '/app/shop?view=my-listings' : '/app/store?tab=reviews',
  });
  const [dto] = await attachReviewAndPhone([order], req.user);
  res.status(201).json({ order: dto });
}));

export { shopRouter, cartRouter, wishlistRouter, ordersRouter };
