import express from 'express';
import { config } from '../config.js';
import { Batch, Deposit, SensorReading } from '../models.js';
import { asyncHandler, round } from '../utils.js';
import { getSettings, money } from '../services/core.js';
import { buildPassportFromToken, estimateCo2 } from '../services/estimates.js';
import { getActiveListings } from '../services/marketplace.js';

const router = express.Router();

router.get('/config', (_req, res) => {
  res.json({
    appName: 'CompostIQ',
    demoMode: config.demoMode,
    simulatorEnabled: config.enableSimulator,
    assistantEnabled: Boolean(config.groqApiKey),
  });
});

router.get('/public/impact', asyncHandler(async (_req, res) => {
  // Only real hardware readings count as real unit data. Demo/simulated telemetry never appears here as real impact.
  const realBatchIds = await SensorReading.distinct('batchId', { source: 'hardware', batchId: { $ne: null } });
  if (!realBatchIds.length) {
    return res.json({
      hasRealUnitData: false,
      message: 'No real unit data yet. Impact numbers will appear only after a physical bin sends sensor readings.',
      fields: ['Waste processed', 'Compost produced', 'Compost reused', 'Compost sold', 'Estimated CO₂e avoided'],
    });
  }
  const batches = await Batch.find({ batchId: { $in: realBatchIds } }).lean();
  const processed = batches.reduce((s, b) => s + (b.startingWeightKg || 0), 0);
  const produced = batches.reduce((s, b) => s + (b.harvest?.finalWeightKg || 0), 0);
  const reused = batches.reduce((s, b) => s + (b.reusedKg || 0), 0);
  const sold = batches.reduce((s, b) => s + (b.soldKg || 0), 0);
  const settings = await getSettings();
  res.json({
    hasRealUnitData: true,
    processedKg: round(processed, 1),
    producedKg: round(produced, 1),
    reusedKg: round(reused, 1),
    soldKg: round(sold, 1),
    co2Avoided: estimateCo2(processed, settings),
  });
}));

router.get('/public/shop-preview', asyncHandler(async (_req, res) => {
  if (!config.demoMode) return res.json({ demoData: false, listings: [] });
  const settings = await getSettings();
  const listings = await getActiveListings({ viewer: null, settings });
  res.json({ demoData: true, listings: listings.slice(0, 3) });
}));

router.get('/public/passport/:token', asyncHandler(async (req, res) => {
  const token = String(req.params.token || '');
  if (token.length < 16) return res.status(404).json({ error: 'Passport not found' });
  const passport = await buildPassportFromToken(token);
  if (!passport) return res.status(404).json({ error: 'Passport not found' });
  res.set('Cache-Control', 'no-store');
  res.json({ passport });
}));

export default router;
