import mongoose from 'mongoose';
import { Batch, Cart, Listing, Review, Society, Wishlist } from '../models.js';
import { round } from '../utils.js';
import { distanceFromUser } from './core.js';
import { isBatchListable } from './estimates.js';

export async function ratingMapForSellers(sellerIds) {
  const ids = [...new Set(sellerIds.map(String))].map((id) => new mongoose.Types.ObjectId(id));
  if (!ids.length) return new Map();
  const rows = await Review.aggregate([
    { $match: { sellerId: { $in: ids }, hidden: false } },
    { $group: { _id: '$sellerId', avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), { avg: round(r.avg, 1), count: r.count }]));
}

export async function listingDTO(listing, { batch, society, rating, viewer = null, wishlistIds = [], detail = false } = {}) {
  const viewerId = viewer ? String(viewer._id) : null;
  const isOwner = Boolean(viewerId && String(listing.sellerId) === viewerId);
  const distance = viewer && society ? distanceFromUser(viewer, society) : null;
  const photos = (listing.photos || []).map((p) => p.dataUrl);
  const dto = {
    id: String(listing._id),
    batchId: listing.batchId,
    societyId: String(listing.societyId),
    society: society ? { id: String(society._id), name: society.name, area: society.area, city: society.city, status: society.status } : null,
    title: listing.title,
    description: listing.description || '',
    pricePerKg: listing.pricePerKg,
    quantityKg: listing.quantityKg,
    availableKg: listing.availableKg,
    reservedKg: listing.reservedKg,
    soldKg: listing.soldKg,
    maturityLabel: listing.maturityLabel || 'Fully cured',
    qualitySummary: listing.qualitySummary || '',
    qualityScore: listing.qualityScore || 0,
    intendedUse: listing.intendedUse,
    sellerType: listing.sellerType,
    sellerName: listing.sellerName,
    sellerRating: rating || { avg: 0, count: 0 },
    distanceKm: distance,
    passportToken: listing.passportToken,
    createdAt: listing.createdAt,
    photos: detail ? photos : photos.slice(0, 1),
    photo: photos[0] || '',
    isOwner,
    canBuy: Boolean(viewer && ['resident', 'buyer'].includes(viewer.role) && !isOwner),
    wishlisted: wishlistIds.map(String).includes(String(listing._id)),
    status: listing.status,
    rejectionReason: listing.rejectionReason || '',
    removedReason: listing.removedReason || '',
    seededDemo: Boolean(listing.seededDemo),
  };
  if (detail) {
    dto.batch = batch
      ? {
          batchId: batch.batchId,
          stage: batch.harvest?.finalWeightKg != null ? 'Harvested' : batch.stage,
          curingDays: batch.harvest?.curingDaysAtHarvest ?? null,
          peakTemperature: batch.peakTemperature,
          finalMoisture: batch.harvest?.finalMoisture ?? null,
          inspectionResult: batch.inspection?.result || 'pending',
          wasteType: batch.wasteType,
        }
      : null;
    const reviews = await Review.find({ listingId: listing._id, hidden: false }).sort({ createdAt: -1 }).limit(20).lean();
    dto.reviews = reviews.map((r) => ({
      id: String(r._id),
      rating: r.rating,
      comment: r.comment,
      buyerDisplay: 'Verified buyer',
      seededDemo: Boolean(r.seededDemo),
      createdAt: r.createdAt,
    }));
  }
  return dto;
}

export async function getActiveListings({ viewer = null, settings = null } = {}) {
  const listings = await Listing.find({ status: 'active' }).sort({ createdAt: -1 }).lean();
  if (!listings.length) return [];
  const batchCodes = [...new Set(listings.map((l) => l.batchId))];
  const batches = await Batch.find({ batchId: { $in: batchCodes } }).lean();
  const batchMap = new Map(batches.map((b) => [b.batchId, b]));
  const societyIds = [...new Set(listings.map((l) => String(l.societyId)))];
  const societies = await Society.find({ _id: { $in: societyIds } }).lean();
  const societyMap = new Map(societies.map((s) => [String(s._id), s]));
  const ratings = await ratingMapForSellers(listings.map((l) => l.sellerId));
  const wishlist = viewer ? await Wishlist.findOne({ userId: viewer._id }).lean() : null;
  const wishIds = wishlist?.listingIds || [];
  const out = [];
  for (const l of listings) {
    const batch = batchMap.get(l.batchId);
    const society = societyMap.get(String(l.societyId));
    if (!batch || !society || !isBatchListable(batch, settings)) continue;
    if (l.availableKg <= 0) continue;
    out.push(
      await listingDTO(l, { batch, society, rating: ratings.get(String(l.sellerId)), viewer, wishlistIds: wishIds, detail: false })
    );
  }
  return out;
}

export async function hydrateCart(user) {
  const cart = await Cart.findOne({ userId: user._id }).lean();
  if (!cart || !cart.items?.length) return { items: [], subtotal: 0, itemCount: 0 };
  const listings = await Listing.find({ _id: { $in: cart.items.map((i) => i.listingId) } }).lean();
  const listingMap = new Map(listings.map((l) => [String(l._id), l]));
  const batches = await Batch.find({ batchId: { $in: listings.map((l) => l.batchId) } }).lean();
  const batchMap = new Map(batches.map((b) => [b.batchId, b]));
  const items = [];
  let subtotal = 0;
  for (const item of cart.items) {
    const listing = listingMap.get(String(item.listingId));
    if (!listing) continue;
    const batch = batchMap.get(listing.batchId);
    let issue = '';
    if (listing.status !== 'active') issue = 'This listing is no longer active';
    else if (!batch || !isBatchListable(batch)) issue = 'This batch is not currently listable';
    else if (listing.availableKg + 0.0001 < item.quantityKg) issue = `Only ${listing.availableKg} kg unreserved stock remains`;
    else if (String(listing.sellerId) === String(user._id)) issue = 'You cannot buy your own listing';
    const lineTotal = round(listing.pricePerKg * item.quantityKg, 2);
    if (!issue) subtotal += lineTotal;
    items.push({
      listingId: String(listing._id),
      batchId: listing.batchId,
      title: listing.title,
      quantityKg: item.quantityKg,
      availableKg: listing.availableKg,
      pricePerKg: listing.pricePerKg,
      lineTotal,
      photo: listing.photos?.[0]?.dataUrl || '',
      sellerId: String(listing.sellerId),
      sellerName: listing.sellerName,
      sellerType: listing.sellerType,
      societyId: String(listing.societyId),
      status: listing.status,
      issue,
    });
  }
  return { items, subtotal: round(subtotal, 2), itemCount: items.length };
}

export function serializeOrder(order) {
  if (!order) return null;
  const o = typeof order.toObject === 'function' ? order.toObject() : order;
  return {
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
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

export async function serializeOrderWithReview(order, userId = null) {
  const dto = serializeOrder(order);
  const review = await Review.findOne({ orderId: dto.id }).lean();
  dto.review = review
    ? { id: String(review._id), rating: review.rating, comment: review.comment, hidden: review.hidden, createdAt: review.createdAt }
    : null;
  dto.canReview = Boolean(userId && dto.status === 'Delivered' && String(dto.buyerId) === String(userId) && !review);
  return dto;
}

export function normalizeSlug(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
