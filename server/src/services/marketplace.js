import mongoose from 'mongoose';
import { Batch, Cart, Deposit, Listing, Order, Review, Society, User, Wishlist } from '../models.js';
import { round } from '../utils.js';
import { distanceFromUser, getSettings } from './core.js';
import { computeQuality, curingDaysOf, isBatchListable } from './estimates.js';
import { serializeLabReport } from './labReports.js';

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

/**
 * Estimate-only buyer matching and indicative price for a harvested batch.
 * Uses recorded data only: available stock, buyer past orders (non-cancelled),
 * buyer default address coordinates when recorded, curing days, contamination
 * flags and a lab report when one is on record. Never invents missing data.
 */
export async function buyerMatchesForBatch({ batch, settings = null, limit = 5 } = {}) {
  if (!batch) return null;
  const b = typeof batch.toObject === 'function' ? batch.toObject() : batch;
  const cfg = settings || (await getSettings());
  const availableKg = round(Math.max(0, (b.unlistedKg || 0) - 0), 2);
  const curingDays = b.harvest?.curingDaysAtHarvest ?? curingDaysOf(b);

  const deposits = await Deposit.find({ societyId: b.societyId, batchId: b.batchId })
    .select('status contaminationFlag')
    .lean();
  const verified = deposits.filter((d) => d.status !== 'pending');
  const flagged = verified.filter((d) => d.contaminationFlag || d.status === 'flagged');
  const contaminationRatio = verified.length ? flagged.length / verified.length : 0;
  const quality = computeQuality(b, { settings: cfg, contaminationRatio });
  const labReport = serializeLabReport(b.labReport);
  const hasLabReport = Boolean(labReport);
  const labReportData = hasLabReport
    ? { label: 'Lab report', value: `On record — ${labReport.reportNumber} (${labReport.labName})`, source: 'Lab report attached to this batch' }
    : { label: 'Lab report', value: 'Not on record', source: 'No lab report is attached to this batch' };

  const society = await Society.findById(b.societyId).lean();
  const buyers = await User.find({ role: 'buyer', active: true }).select('name organisation addresses').lean();
  const buyerIds = buyers.map((u) => u._id);
  const orders = await Order.find({ buyerId: { $in: buyerIds } })
    .select('buyerId status items totalAmount createdAt')
    .sort({ createdAt: 1 })
    .lean();

  const matchRows = buyers.map((buyer) => {
    const allOrders = orders.filter((o) => String(o.buyerId) === String(buyer._id));
    const validOrders = allOrders.filter((o) => o.status !== 'Cancelled');
    const cancelledCount = allOrders.length - validOrders.length;
    const pastKg = round(validOrders.reduce((s, o) => s + (o.items || []).reduce((t, it) => t + (Number(it.quantityKg) || 0), 0), 0), 2);
    const ordersCount = validOrders.length;
    const deliveredCount = validOrders.filter((o) => o.status === 'Delivered').length;
    const avgOrderKg = ordersCount ? round(pastKg / ordersCount, 2) : null;
    const lastOrderAt = validOrders.length
      ? validOrders.reduce((latest, o) => (new Date(o.createdAt) > new Date(latest) ? o.createdAt : latest), validOrders[0].createdAt)
      : null;
    const repeatBatchOrders = validOrders.filter((o) => (o.items || []).some((it) => it.batchId === b.batchId)).length;
    const distanceKm = society ? distanceFromUser(buyer, society) : null;

    let score = 0;
    if (ordersCount) {
      score += Math.min(40, ordersCount * 10 + deliveredCount * 5);
      if (avgOrderKg > 0 && availableKg > 0) {
        score += 25 * (Math.min(avgOrderKg, availableKg) / Math.max(avgOrderKg, availableKg));
      }
    }
    if (distanceKm != null) score += Math.max(0, 20 - distanceKm * 0.5);
    score += Math.min(15, repeatBatchOrders * 10);
    score += quality.score * 0.1;
    const matchScore = round(Math.max(0, Math.min(100, score)), 0);

    let recommendedQtyKg = null;
    if (ordersCount && availableKg > 0 && avgOrderKg > 0) {
      recommendedQtyKg = round(Math.min(availableKg, Math.max(avgOrderKg, 1)), 2);
    }

    const missing = [];
    if (!ordersCount) missing.push('No past orders recorded for this buyer');
    if (distanceKm == null) missing.push('No default address coordinates recorded for this buyer');
    if (!hasLabReport) missing.push('No lab report on record for this batch');

    const reasonParts = [];
    if (ordersCount) {
      reasonParts.push(
        `Ordered ${ordersCount} time${ordersCount === 1 ? '' : 's'} (${pastKg} kg total, average ${avgOrderKg} kg per order)` +
        `${repeatBatchOrders ? `, including ${repeatBatchOrders} order${repeatBatchOrders === 1 ? '' : 's'} for this batch` : ''}.`
      );
      reasonParts.push(
        availableKg > 0
          ? `Available stock is ${availableKg} kg; suggested trial quantity ${recommendedQtyKg} kg fits the past order size.`
          : 'No unlisted stock is available to offer.'
      );
    } else {
      reasonParts.push(activeBuyerNote(buyer));
      reasonParts.push('No quantity is suggested while past order sizes are missing.');
    }
    reasonParts.push(distanceKm == null
      ? 'Distance is not calculated because the buyer default address has no coordinates recorded.'
      : `Default address is about ${round(distanceKm, 1)} km from the society.`);
    reasonParts.push(
      `Batch record: ${round(curingDays, 1)} curing days, ${(contaminationRatio * 100).toFixed(1)}% flagged verified deposits, indicative quality ${quality.score}/100.`
    );
    reasonParts.push(hasLabReport
      ? `Lab report ${labReport.reportNumber} from ${labReport.labName} is attached to this batch and is cited only as recorded there.`
      : 'No lab report is on record, so no nutrient, organic or edible-crop claim is made.');

    const data = [
      { label: 'Available stock', value: `${availableKg} kg`, source: 'Batch inventory record (unlisted kg)' },
      { label: 'Past orders', value: ordersCount ? `${ordersCount} order${ordersCount === 1 ? '' : 's'} · ${pastKg} kg` : 'No orders recorded', source: 'Recorded Order records (non-cancelled)' },
      { label: 'Average order size', value: avgOrderKg != null ? `${avgOrderKg} kg` : 'Not recorded', source: 'Calculated from past orders' },
      { label: 'Orders for this batch', value: repeatBatchOrders ? `${repeatBatchOrders}` : 'None recorded', source: 'Recorded Order line items' },
      { label: 'Distance', value: distanceKm != null ? `${round(distanceKm, 1)} km` : 'Not available (no default address coordinates)', source: 'Buyer default address lat/lng and society location' },
      { label: 'Curing days', value: `${round(curingDays, 1)} days`, source: 'Batch stage timestamps / harvest record' },
      { label: 'Contamination flags', value: `${(contaminationRatio * 100).toFixed(1)}%`, source: 'Verified deposit records' },
      labReportData,
    ];

    return {
      buyerId: String(buyer._id),
      buyerName: buyer.organisation || buyer.name || 'Buyer account',
      matchScore,
      recommendedQtyKg,
      distanceKm: distanceKm != null ? round(distanceKm, 1) : null,
      pastOrders: ordersCount,
      pastOrdersKg: pastKg,
      avgOrderKg,
      deliveredOrders: deliveredCount,
      cancelledOrders: cancelledCount,
      repeatBatchOrders,
      lastOrderAt,
      canEstimateQuantity: recommendedQtyKg != null,
      reason: reasonParts.join(' '),
      data,
      missing,
      estimate: true,
      indicative: true,
    };
  });

  matchRows.sort((a, b2) => b2.matchScore - a.matchScore || b2.pastOrdersKg - a.pastOrdersKg);

  return {
    batchId: b.batchId,
    societyId: String(b.societyId),
    estimate: true,
    indicative: true,
    label: 'Estimate / Indicative',
    availableKg,
    labReport: hasLabReport
      ? { labName: labReport.labName, reportNumber: labReport.reportNumber, reportedAt: labReport.reportedAt }
      : null,
    generatedAt: new Date(),
    priceSuggestion: {
      ...quality.priceSuggestion,
      estimate: true,
      label: 'Estimate / Indicative',
      reasons: quality.priceSuggestion.reasons,
    },
    buyers: matchRows.slice(0, limit),
    note: 'Buyer matches are indicative estimates from recorded data only (order history, default address coordinates when present, available stock and batch records). They are not a demand forecast or a sales commitment. Missing data is listed per buyer. A lab report is cited only when one is attached to the batch.',
  };
}

function activeBuyerNote(buyer) {
  const label = buyer.organisation || buyer.name || 'Buyer account';
  return `${label} is an active buyer account with no order history on record.`;
}

export function normalizeSlug(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
