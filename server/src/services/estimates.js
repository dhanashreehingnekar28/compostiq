import { Batch, Deposit, PackagedBag, SensorReading, Society } from '../models.js';
import { clamp, round } from '../utils.js';

export const STAGE_ORDER = ['Active', 'Curing', 'Ready for Harvest'];

export function currentStage(batch) {
  return batch?.harvest?.finalWeightKg != null ? 'Harvested' : batch?.stage || 'Active';
}

export function curingDaysOf(batch, now = new Date()) {
  if (batch?.harvest?.curingDaysAtHarvest != null) return batch.harvest.curingDaysAtHarvest;
  if (!batch?.curingStartedAt) return 0;
  return Math.max(0, (now.getTime() - new Date(batch.curingStartedAt).getTime()) / 86400000);
}

export function isBatchListable(batch, settings = null) {
  if (!batch?.harvest || !(batch.harvest.finalWeightKg > 0)) return false;
  if (batch.inspection?.result !== 'approved') return false;
  if (!batch.inspection?.inspectedAt) return false;
  if (settings && (batch.harvest.curingDaysAtHarvest || 0) < settings.minCuringDays) return false;
  return true;
}

export async function getDepositStats(societyId, batchId) {
  const deposits = await Deposit.find({ societyId, batchId }).select('householdId weightKg status contaminationFlag').lean();
  const total = deposits.reduce((s, d) => s + d.weightKg, 0);
  const verified = deposits.filter((d) => d.status === 'verified' || d.status === 'flagged');
  const flagged = deposits.filter((d) => d.contaminationFlag || d.status === 'flagged');
  const verifiedKg = verified.reduce((s, d) => s + d.weightKg, 0);
  return {
    depositsCount: deposits.length,
    totalRecordedKg: round(total, 2),
    verifiedCount: verified.length,
    verifiedKg: round(verifiedKg, 2),
    flaggedCount: flagged.length,
    contaminationRatio: verified.length ? flagged.length / verified.length : 0,
  };
}

export function computeMaturity(batch, { settings, latestReading = null, contaminationRatio = 0, now = new Date() } = {}) {
  const stage = currentStage(batch);
  const ageDays = Math.max(0, (now.getTime() - new Date(batch.date).getTime()) / 86400000);
  const curingDays = curingDaysOf(batch, now);
  const peak = Number(batch.peakTemperature || latestReading?.temperature || 0);
  const moisture =
    batch.harvest?.finalMoisture != null
      ? batch.harvest.finalMoisture
      : latestReading?.moisture != null
        ? latestReading.moisture
        : null;
  const target = settings.moistureTarget;
  const low = settings.moistureLow;
  const high = settings.moistureHigh;
  const minCuring = Math.max(1, settings.minCuringDays);
  const targetDuration = Math.max(10, settings.maxBatchAgeDays);

  let score = 0;
  const reasons = [];
  const data = [];

  if (stage === 'Harvested') {
    return {
      score: 100,
      label: 'Harvested — measured final weight recorded',
      stage,
      ageDays: round(ageDays, 1),
      curingDays: round(curingDays, 1),
      peakTemperature: round(peak, 1),
      latestMoisture: moisture == null ? null : round(moisture, 1),
      reasons: ['The batch was harvested. Measured harvest weight is shown separately from estimates.'],
      data: [{ label: 'Final weight', value: `${batch.harvest.finalWeightKg} kg`, source: 'Operator-measured harvest record' }],
      isEstimate: true,
    };
  }

  const stageScore = stage === 'Active' ? 15 : stage === 'Curing' ? 50 : 70;
  score += stageScore;
  reasons.push(`Lifecycle stage is ${stage}.`);

  const ageScore = clamp(ageDays / targetDuration, 0, 1) * 15;
  score += ageScore;
  data.push({ label: 'Batch age', value: `${round(ageDays, 1)} days`, source: `Batch start date; target duration ${targetDuration} days` });

  let tempScore = 0;
  if (peak >= 55) tempScore = 10;
  else if (peak >= 45) tempScore = 8;
  else if (peak >= 40) tempScore = 4;
  score += tempScore;
  data.push({ label: 'Peak temperature', value: `${round(peak, 1)} °C`, source: 'Highest recorded DS18B20 reading for this batch' });

  let moistureScore = 0;
  if (moisture != null) {
    if (moisture >= low && moisture <= high) moistureScore = 10;
    else if (Math.abs(moisture - target) <= 15) moistureScore = 5;
  }
  score += moistureScore;
  data.push({
    label: 'Latest moisture',
    value: moisture == null ? 'No reading' : `${round(moisture, 1)}%`,
    source: `Capacitive sensor; target band ${low}–${high}%`,
  });

  if (stage !== 'Active') {
    const curingScore = clamp(curingDays / minCuring, 0, 1) * 10;
    score += curingScore;
    data.push({ label: 'Curing time', value: `${round(curingDays, 1)} days`, source: `Minimum curing period ${minCuring} days` });
  }

  const penalty = Math.min(15, contaminationRatio * 50);
  score -= penalty;
  if (contaminationRatio > 0) {
    reasons.push(`${(contaminationRatio * 100).toFixed(1)}% of verified deposits were flagged for contamination, reducing the estimate.`);
  }
  if (moisture != null && moisture < low) reasons.push(`Moisture ${round(moisture, 1)}% is below the dry threshold of ${low}%.`);
  if (moisture != null && moisture > high) reasons.push(`Moisture ${round(moisture, 1)}% is above the wet threshold of ${high}%.`);
  if (peak < 45) reasons.push(`Peak temperature ${round(peak, 1)} °C is below the 45 °C thermophilic marker used by this estimate.`);
  if (stage !== 'Active' && curingDays < minCuring) reasons.push(`Only ${round(curingDays, 1)} curing days recorded; ${minCuring} required before approval.`);

  score = clamp(Math.round(score), 0, 100);
  let label;
  if (stage === 'Active') label = score >= 55 ? 'Progressing — not yet mature' : 'Not yet mature';
  else if (stage === 'Curing') label = score >= 75 ? 'Approaching maturity' : 'Still curing';
  else label = score >= 80 ? 'Likely mature — verify in inspection' : 'At harvest stage — verify in inspection';

  reasons.unshift(
    `Estimate combines lifecycle stage (${stage}), batch age (${round(ageDays, 1)} days), peak temperature (${round(peak, 1)} °C), latest moisture (${moisture == null ? 'n/a' : `${round(moisture, 1)}%`})${stage !== 'Active' ? `, curing time (${round(curingDays, 1)} days)` : ''} and contamination flags.`
  );

  return {
    score,
    label,
    stage,
    ageDays: round(ageDays, 1),
    curingDays: round(curingDays, 1),
    peakTemperature: round(peak, 1),
    latestMoisture: moisture == null ? null : round(moisture, 1),
    reasons,
    data,
    isEstimate: true,
  };
}

export function computeOutputPrediction(batch, { settings, contaminationRatio = 0 } = {}) {
  const stage = batch.stage || 'Active';
  let baseFactor = stage === 'Active' ? 0.22 : stage === 'Curing' ? 0.26 : 0.29;
  const base = Number(batch.startingWeightKg || 0);
  const contaminationAdjustment = Math.min(0.06, contaminationRatio * 0.15);
  const factor = Math.max(0.08, baseFactor - contaminationAdjustment);
  const kg = base * factor;
  return {
    kg: round(kg, 1),
    factor: round(factor, 3),
    baseFactor,
    stage,
    startingWeightKg: round(base, 1),
    contaminationAdjustment: round(contaminationAdjustment, 3),
    isEstimate: true,
    reasons: [
      `Planning estimate: ${round(base, 1)} kg recorded starting weight × ${round(factor, 3)} expected yield factor for the ${stage} stage${contaminationAdjustment > 0 ? `, reduced for contamination flags` : ''}. Actual output is only known when the operator weighs the harvest.`,
    ],
    data: [
      { label: 'Starting weight', value: `${round(base, 1)} kg`, source: 'Sum of recorded deposits in this batch' },
      { label: 'Yield factor', value: `${round(factor, 3)}`, source: `Stage factor ${baseFactor}${contaminationAdjustment > 0 ? ` − ${round(contaminationAdjustment, 3)} contamination adjustment` : ''}` },
    ],
  };
}

export function computeShareBack(society, batch, householdDepositKg, totalVerifiedKg) {
  const percent = Number(society?.shareBackPercent || 0);
  const finalWeight = Number(batch?.harvest?.finalWeightKg || 0);
  if (percent <= 0 || !(finalWeight > 0) || !(totalVerifiedKg > 0)) return 0;
  const shareOfDeposits = householdDepositKg / totalVerifiedKg;
  return round(shareOfDeposits * (percent / 100) * finalWeight, 2);
}

export function generateIntendedUse(batch, settings) {
  const approved = batch.inspection?.result === 'approved';
  const harvested = Boolean(batch.harvest?.finalWeightKg > 0);
  const curingDays = batch.harvest?.curingDaysAtHarvest ?? curingDaysOf(batch);
  const peak = Number(batch.harvest?.peakTemperatureAtHarvest ?? batch.peakTemperature ?? 0);
  const moisture = batch.harvest?.finalMoisture ?? null;
  const basis = {
    stage: currentStage(batch),
    curingDays: round(curingDays, 1),
    peakTemperature: round(peak, 1),
    finalMoisture: moisture == null ? null : round(moisture, 1),
    inspectionResult: batch.inspection?.result || 'pending',
  };
  if (!approved || !harvested || curingDays < settings.minCuringDays) {
    return { label: 'Not yet assessed — operator approval and harvest are required', basis, generated: false };
  }
  const moistureOk = moisture != null && moisture >= settings.moistureLow && moisture <= settings.moistureHigh;
  if (peak >= 45 && moistureOk) {
    return {
      label: 'Suitable for garden beds and potted plants',
      basis,
      generated: true,
      note: 'Generated only from recorded stage, curing days, peak temperature, final moisture and operator approval. No nutrient, organic or edible-crop claim is made.',
    };
  }
  return {
    label: 'Suitable for landscaping and soil conditioning',
    basis,
    generated: true,
    note: 'Generated only from recorded stage, curing days, peak temperature, final moisture and operator approval. No nutrient, organic or edible-crop claim is made.',
  };
}

export function computeQuality(batch, { settings, contaminationRatio = 0 } = {}) {
  const curingDays = batch.harvest?.curingDaysAtHarvest ?? curingDaysOf(batch);
  const peak = Number(batch.harvest?.peakTemperatureAtHarvest ?? batch.peakTemperature ?? 0);
  const moisture = batch.harvest?.finalMoisture ?? null;
  const target = settings.moistureTarget;
  const minCuring = Math.max(1, settings.minCuringDays);

  const curing = clamp(curingDays / (minCuring * 2), 0, 1) * 25;
  let temp = 5;
  if (peak >= 55) temp = 25;
  else if (peak >= 50) temp = 20;
  else if (peak >= 45) temp = 15;
  let moist = 4;
  if (moisture != null) {
    const diff = Math.abs(moisture - target);
    if (diff <= 5) moist = 25;
    else if (diff <= 10) moist = 18;
    else if (diff <= 15) moist = 10;
  }
  const clean = clamp(1 - contaminationRatio * 2, 0, 1) * 25;
  const score = clamp(Math.round(curing + temp + moist + clean), 0, 100);

  const low = Math.max(5, 9 + score * 0.12 - 2);
  const high = 9 + score * 0.12 + 2;
  const suggested = Math.round((low + high) / 2);

  const reasons = [
    `Indicative only: based on recorded curing time (${round(curingDays, 1)} days), peak temperature (${round(peak, 1)} °C), final moisture (${moisture == null ? 'n/a' : `${round(moisture, 1)}%`}) and contamination flags. Market demand is not included.`,
  ];
  const summaryParts = [
    `${round(curingDays, 1)} curing days`,
    `peak ${round(peak, 1)} °C`,
    `final moisture ${moisture == null ? 'n/a' : `${round(moisture, 1)}%`}`,
    contaminationRatio > 0 ? `${(contaminationRatio * 100).toFixed(1)}% flagged deposits` : 'no flagged deposits',
  ];
  const maturityLabel = curingDays >= minCuring * 2 ? 'Extra cured' : 'Fully cured';
  return {
    score,
    maturityLabel,
    qualitySummary: summaryParts.join(' · '),
    priceSuggestion: {
      suggestedPricePerKg: suggested,
      min: round(low, 0),
      max: round(high, 0),
      currency: 'INR',
      indicative: true,
      isEstimate: true,
      score,
      reasons,
      data: [
        { label: 'Curing time', value: `${round(curingDays, 1)} days`, source: 'Stage timestamps' },
        { label: 'Peak temperature', value: `${round(peak, 1)} °C`, source: 'Sensor readings' },
        { label: 'Final moisture', value: moisture == null ? 'n/a' : `${round(moisture, 1)}%`, source: 'Sensor reading at harvest' },
        { label: 'Contamination flags', value: `${(contaminationRatio * 100).toFixed(1)}%`, source: 'Verified deposits' },
      ],
    },
  };
}

export function estimateCo2(processedKg, settings) {
  const factor = settings.co2FactorPerKg;
  return {
    kg: round(processedKg * factor, 1),
    factor,
    isEstimate: true,
    reasons: [
      `Estimate only: ${round(processedKg, 1)} kg recorded wet waste × ${factor} kg CO₂e per kg planning factor. This is not a measured emission reduction or a verified carbon credit.`,
    ],
  };
}

export async function buildPassportFromToken(token) {
  const bag = await PackagedBag.findOne({ qrToken: token }).lean();
  let batch;
  if (bag) batch = await BatchLookupByBatchId(bag.batchId);
  if (!batch) batch = await BatchLookupByPassport(token);
  if (!batch) return null;

  const society = await Society.findById(batch.societyId).lean();
  const settings = await import('./core.js').then((m) => m.getSettings());
  const deposits = await Deposit.find({ societyId: batch.societyId, batchId: batch.batchId }).select('status contaminationFlag').lean();
  const verified = deposits.filter((d) => d.status !== 'pending');
  const flagged = verified.filter((d) => d.contaminationFlag || d.status === 'flagged');
  const contaminationRatio = verified.length ? flagged.length / verified.length : 0;
  const intended = generateIntendedUse(batch, settings);
  const quality = computeQuality(batch, { settings, contaminationRatio });
  const readings = await SensorReading.find({ batchId: batch.batchId }).sort({ timestamp: 1 }).select('timestamp temperature moisture').lean();
  const stride = Math.max(1, Math.ceil(readings.length / 70));
  const history = readings
    .filter((_, idx) => idx % stride === 0 || idx === readings.length - 1)
    .map((r) => ({
      at: r.timestamp,
      temperature: r.temperature,
      moisture: r.moisture,
    }));
  const latestBag = bag || (await PackagedBag.findOne({ batchId: batch.batchId }).sort({ packedAt: -1 }).lean());
  const hasHardware = await SensorReading.exists({ batchId: batch.batchId, source: 'hardware' });
  const curingDays = batch.harvest?.curingDaysAtHarvest ?? curingDaysOf(batch);
  const finalMoisture = batch.harvest?.finalMoisture ?? null;

  return {
    tokenType: bag ? 'bag' : 'batch',
    batchId: batch.batchId,
    societyName: society?.name || '',
    societyArea: society?.area || '',
    stage: currentStage(batch),
    stageHistory: (batch.stageHistory || []).map((s) => ({ stage: s.stage, at: s.at })),
    curingDays: round(curingDays, 1),
    peakTemperature: round(batch.harvest?.peakTemperatureAtHarvest ?? batch.peakTemperature ?? 0, 1),
    finalMoisture: finalMoisture == null ? null : round(finalMoisture, 1),
    temperatureMoistureHistory: history,
    inspectionResult: batch.inspection?.result || 'pending',
    operatorApproval: {
      approved: batch.inspection?.result === 'approved',
      approvedOn: batch.inspection?.inspectedAt || null,
      label: batch.inspection?.result === 'approved' ? 'Approved by Processing Operator' : 'Not approved',
    },
    intendedUse: intended.generated ? intended.label : null,
    intendedUseBasis: intended.basis,
    qualitySummary: quality.qualitySummary,
    packedDate: latestBag?.packedAt || batch.harvest?.harvestedAt || null,
    bagCode: bag?.bagCode || null,
    bagWeightKg: bag?.weightKg || null,
    demoData: !hasHardware,
    generatedAt: new Date(),
    note: 'Public, read-only compost passport. It contains no household or personal data. Intended use is generated only from recorded batch data; no nutrient, organic or edible-crop claim is made.',
  };
}

async function BatchLookupByBatchId(batchId) {
  return Batch.findOne({ batchId }).lean();
}

async function BatchLookupByPassport(token) {
  return Batch.findOne({ passportToken: token }).lean();
}
