import { Alert, Batch, Deposit, DepositSession, SensorReading } from '../models.js';
import { HttpError, clamp, round } from '../utils.js';
import { computeDeviceStatus, getSettings, getStirInfo, nextDayCounters, notifyRole } from './core.js';
import { currentStage } from './estimates.js';

const OPEN_ALERT_STATUSES = ['open', 'acknowledged'];

export async function createAlertIfNew({ device, batch = null, type, severity = 'medium', title, message, data = {} }) {
  const existing = await Alert.findOne({
    deviceId: device.deviceId,
    type,
    ...(batch?._id ? { batchId: batch._id } : {}),
    status: { $in: OPEN_ALERT_STATUSES },
  });
  if (existing) return null;

  const alert = await Alert.create({
    societyId: device.societyId,
    deviceId: device.deviceId,
    batchId: batch?._id || null,
    batchCode: batch?.batchId || '',
    type,
    severity,
    title,
    message,
    data,
    status: 'open',
  });

  if (batch?._id) {
    await Batch.updateOne(
      { _id: batch._id },
      {
        $push: {
          events: {
            type: 'alert',
            title: title,
            at: new Date(),
            byName: 'Rule engine',
            data: { type, severity, message },
          },
        },
      }
    );
  }
  await notifyRole(device.societyId, ['operator'], {
    type: 'alert',
    title: `Alert: ${title}`,
    body: message,
    link: '/app/dashboard',
  });
  return alert;
}

async function evaluateReadingAlerts(device, batch, reading, settings) {
  if (!batch) return [];
  const created = [];
  const push = async (payload) => {
    const alert = await createAlertIfNew({ device, batch, ...payload });
    if (alert) created.push(alert);
  };

  if (reading.fault) {
    await push({
      type: 'sensor_fault',
      severity: 'high',
      title: 'Sensor fault reported',
      message: `The device reported a sensor fault: ${reading.fault}. Treat readings as unreliable until cleared.`,
      data: { fault: reading.fault, readingId: String(reading._id) },
    });
  }

  const temp = reading.temperature;
  const moisture = reading.moisture;
  const stage = currentStage(batch);

  if (temp != null && temp > settings.tempHigh) {
    await push({
      type: 'high_temperature',
      severity: 'high',
      title: `High temperature: ${round(temp, 1)} °C`,
      message: `Temperature is above the configured limit of ${settings.tempHigh} °C. Check aeration and inspect the batch.`,
      data: { temperature: temp, threshold: settings.tempHigh, readingId: String(reading._id) },
    });
  }
  if (temp != null && temp < settings.tempLow) {
    await push({
      type: 'low_temperature',
      severity: 'medium',
      title: `Low temperature: ${round(temp, 1)} °C`,
      message: `Temperature is below the configured limit of ${settings.tempLow} °C. The batch may be too wet, too dry or inactive.`,
      data: { temperature: temp, threshold: settings.tempLow, readingId: String(reading._id) },
    });
  }
  if (moisture != null && moisture > settings.moistureHigh) {
    await push({
      type: 'high_moisture',
      severity: 'high',
      title: `High moisture: ${round(moisture, 1)}%`,
      message: `Moisture is above ${settings.moistureHigh}%. Add dry material and improve airflow.`,
      data: { moisture, threshold: settings.moistureHigh, target: settings.moistureTarget, readingId: String(reading._id) },
    });
  }
  if (moisture != null && moisture < settings.moistureLow && stage !== 'Ready for Harvest') {
    await push({
      type: 'low_moisture',
      severity: 'medium',
      title: `Low moisture: ${round(moisture, 1)}%`,
      message: `Moisture is below ${settings.moistureLow}%. A controlled spray or moisture recheck is recommended.`,
      data: { moisture, threshold: settings.moistureLow, target: settings.moistureTarget, readingId: String(reading._id) },
    });
  }
  if (reading.weightKg != null) {
    const expected = Number(batch.startingWeightKg || 0) + Number(batch.dryMaterialAddedKg || 0);
    if (expected > 0.5) {
      const diffPct = (Math.abs(reading.weightKg - expected) / expected) * 100;
      if (diffPct > settings.weightAnomalyPct) {
        await push({
          type: 'weight_anomaly',
          severity: 'medium',
          title: `Weight anomaly: ${round(reading.weightKg, 1)} kg`,
          message: `Load-cell weight differs from expected ${round(expected, 1)} kg by ${round(diffPct, 1)}%, above the ${settings.weightAnomalyPct}% limit.`,
          data: { weightKg: reading.weightKg, expectedKg: round(expected, 1), diffPct: round(diffPct, 1), threshold: settings.weightAnomalyPct },
        });
      }
    }
  }
  return created;
}

async function resolvePendingCorrections(device, batch, reading, settings) {
  if (!batch || reading.moisture == null) return;
  const pending = (batch.corrections || []).filter((c) => c.recheckPending && c.afterMoisture == null);
  if (!pending.length) return;
  for (const c of pending) {
    const before = c.beforeMoisture;
    const after = reading.moisture;
    const target = c.target ?? settings.moistureTarget;
    c.afterMoisture = after;
    c.delta = round(after - before, 2);
    c.improved = Math.abs(target - after) < Math.abs(target - before);
    c.recheckPending = false;
    if (!c.improved) {
      await createAlertIfNew({
        device,
        batch,
        type: 'moisture_not_improved',
        severity: 'medium',
        title: 'Moisture correction did not improve the reading',
        message: `Moisture moved from ${round(before, 1)}% to ${round(after, 1)}% after ${c.type === 'spray' ? 'spraying' : 'adding dry material'}. Target is ${target}%. Review the next action.`,
        data: { correctionId: String(c._id), type: c.type, before, after, target },
      });
    }
  }
  await Batch.updateOne({ _id: batch._id }, { $set: { corrections: batch.corrections } });
}

export async function processReading({ device, batch, data, source = 'simulated', timestamp = new Date() }) {
  const settings = await getSettings();
  const reading = await SensorReading.create({
    societyId: device.societyId,
    deviceId: device.deviceId,
    batchId: batch?.batchId || null,
    temperature: data.temperature ?? null,
    moisture: data.moisture ?? null,
    weightKg: data.weightKg ?? null,
    timestamp,
    source,
    demo: source === 'simulated',
    fault: data.fault || null,
  });

  device.lastSeenAt = timestamp;
  await device.save();

  if (batch) {
    if (data.temperature != null && data.temperature > (batch.peakTemperature || 0)) {
      batch.peakTemperature = data.temperature;
      await Batch.updateOne({ _id: batch._id }, { $max: { peakTemperature: data.temperature } });
    }
    await resolvePendingCorrections(device, batch, reading, settings);
    await evaluateReadingAlerts(device, batch, reading, settings);
    await ensureStirringAlert(device, batch, settings);
  }
  return reading;
}

export function recommendedSprayLitres(batch, moisture, settings) {
  const target = settings.moistureTarget;
  const start = Math.max(Number(batch?.startingWeightKg || 0), 1);
  const raw = ((target - moisture) / 100) * start * 0.15;
  return round(clamp(raw, 0.2, settings.sprayPerRunLimitL), 1);
}

export function recommendedDryMaterialKg(batch, moisture, settings) {
  const target = settings.moistureTarget;
  const start = Math.max(Number(batch?.startingWeightKg || 0), 1);
  const raw = ((moisture - target) / 100) * start * 0.12;
  return round(clamp(raw, 0.3, 12), 1);
}

export async function ensureStirringAlert(device, batch, settings) {
  if (!batch || batch.harvest || !['Active', 'Curing'].includes(batch.stage)) return null;
  const stir = getStirInfo(device, settings);
  if (!stir.due) return null;
  const dueMinutes = Math.round((Date.now() - stir.nextStirAt.getTime()) / 60000);
  return createAlertIfNew({
    device,
    batch,
    type: 'stirring_due',
    severity: 'medium',
    title: 'Stirring is due',
    message: `The batch has not been stirred for ${round((Date.now() - new Date(device.lastStirAt || 0).getTime()) / 3600000, 1)} hours (schedule: every ${settings.stirIntervalHours} h).`,
    data: {
      lastStirAt: device.lastStirAt,
      nextStirAt: stir.nextStirAt,
      intervalHours: settings.stirIntervalHours,
      overdueMinutes: dueMinutes,
    },
  });
}

export function buildRecommendation({ batch, device, latest, settings, stirInfo, stage }) {
  const estimate = true;
  const baseData = latest
    ? [
        { label: 'Temperature', value: `${round(latest.temperature, 1)} °C`, source: `Reading at ${new Date(latest.timestamp).toLocaleString()}` },
        { label: 'Moisture', value: `${round(latest.moisture, 1)}%`, source: `Target band ${settings.moistureLow}–${settings.moistureHigh}%` },
        { label: 'Weight', value: `${round(latest.weightKg, 1)} kg`, source: 'Load cell' },
      ]
    : [];

  if (device.emergencyStop) {
    return {
      action: 'reset',
      title: 'Unit is in emergency stop',
      reason: 'All actuator commands are blocked. Inspect the unit and reset the emergency stop before running stirring or spraying.',
      data: [{ label: 'Emergency stop', value: 'Active', source: `Set at ${device.emergencyStopAt ? new Date(device.emergencyStopAt).toLocaleString() : 'unknown time'}` }],
      estimate,
      severity: 'danger',
    };
  }
  if (!batch) {
    return {
      action: 'start_batch',
      title: 'Start a new batch',
      reason: 'This unit has no open batch, so incoming deposits and readings cannot be linked to a batch.',
      data: [{ label: 'Unit', value: device.name, source: 'Device record' }],
      estimate,
      severity: 'info',
    };
  }
  if (stage === 'Ready for Harvest') {
    if (batch.inspection?.result !== 'approved') {
      return {
        action: 'inspect',
        title: batch.inspection?.result === 'rejected' ? 'Re-inspect the batch' : 'Inspect the batch before harvest',
        reason:
          batch.inspection?.result === 'rejected'
            ? `The previous inspection was rejected${batch.inspection?.notes ? `: ${batch.inspection.notes}` : ''}. Resolve the issues and record a new inspection.`
            : 'The batch is at Ready for Harvest stage. An operator inspection and approval are required before harvesting or listing.',
        data: [
          { label: 'Stage', value: stage, source: 'Batch stage history' },
          { label: 'Curing days', value: `${round((Date.now() - new Date(batch.curingStartedAt || batch.date).getTime()) / 86400000, 1)} days`, source: `Minimum ${settings.minCuringDays} days` },
        ],
        estimate,
        severity: 'info',
      };
    }
    if (!batch.harvest) {
      return {
        action: 'harvest',
        title: 'Harvest and record measured final weight',
        reason: 'The inspection is approved and the batch is fully cured. Weigh the harvested compost and record the measured output.',
        data: [
          { label: 'Inspection', value: 'Approved', source: `Recorded ${batch.inspection?.inspectedAt ? new Date(batch.inspection.inspectedAt).toLocaleString() : ''}` },
          { label: 'Peak temperature', value: `${round(batch.peakTemperature, 1)} °C`, source: 'Sensor readings' },
        ],
        estimate,
        severity: 'info',
      };
    }
    return {
      action: 'pack',
      title: 'Pack bags and print passport labels',
      reason: 'The batch is harvested. Pack measured bags to add stock to inventory and generate a QR compost passport for every bag.',
      data: [{ label: 'Final weight', value: `${batch.harvest.finalWeightKg} kg`, source: 'Measured harvest record' }],
      estimate,
      severity: 'info',
    };
  }

  const moisture = latest?.moisture;
  if (moisture != null && moisture < settings.moistureLow) {
    const dailyRemaining = Math.max(0, round(settings.sprayDailyLimitL - nextDayCounters(device).sprayLitres, 2));
    const litres = Math.min(recommendedSprayLitres(batch, moisture, settings), dailyRemaining);
    if (litres > 0) {
      return {
        action: 'spray',
        title: `Spray ${litres} L of water`,
        reason: `Moisture ${round(moisture, 1)}% is below the dry threshold of ${settings.moistureLow}%. A controlled spray of ${litres} L is calculated to move it toward the ${settings.moistureTarget}% target without exceeding the ${settings.sprayPerRunLimitL} L per-run limit.`,
        data: [...baseData, { label: 'Per-run limit', value: `${settings.sprayPerRunLimitL} L`, source: 'System limits' }, { label: 'Spray left today', value: `${dailyRemaining} L`, source: 'Device daily counters' }],
        estimate,
        litres,
        severity: 'warning',
      };
    }
    return {
      action: 'monitor',
      title: 'Spray limit reached for today',
      reason: `Moisture is low (${round(moisture, 1)}%), but the daily spray limit of ${settings.sprayDailyLimitL} L has been used. Add a small amount of dry material only if moisture is too high, or inspect the sensor and airflow.`,
      data: baseData,
      estimate,
      severity: 'warning',
    };
  }
  if (moisture != null && moisture > settings.moistureHigh) {
    const kg = recommendedDryMaterialKg(batch, moisture, settings);
    return {
      action: 'dry_material',
      title: `Add about ${kg} kg of dry material`,
      reason: `Moisture ${round(moisture, 1)}% is above the wet threshold of ${settings.moistureHigh}%. Adding dry leaves, shredded cardboard or sawdust and improving airflow is recommended; recheck moisture afterwards.`,
      data: baseData,
      estimate,
      kg,
      severity: 'warning',
    };
  }
  if (stirInfo?.due) {
    return {
      action: 'stir',
      title: 'Stir the batch now',
      reason: `The last stir was ${device.lastStirAt ? new Date(device.lastStirAt).toLocaleString() : 'not recorded'} and the ${settings.stirIntervalHours} h stirring interval has elapsed.`,
      data: [{ label: 'Stirring interval', value: `${settings.stirIntervalHours} h`, source: 'System limits' }, ...baseData],
      estimate,
      severity: 'info',
    };
  }
  return {
    action: 'monitor',
    title: 'No correction needed — keep monitoring',
    reason: latest
      ? `Temperature and moisture are within configured bands and stirring is not due yet. Next stir in ${Math.max(0, Math.ceil((stirInfo?.remainingMs || 0) / 60000))} minutes.`
      : 'Waiting for the first sensor reading from this unit.',
    data: baseData,
    estimate,
    severity: 'ok',
  };
}

export async function buildDeviceSnapshot({ device, batch, settings, latest = null }) {
  const reading = latest || (await SensorReading.findOne({ deviceId: device.deviceId }).sort({ timestamp: -1 }).lean());
  const status = computeDeviceStatus(device, reading);
  const stirInfo = getStirInfo(device, settings);
  const stage = batch ? currentStage(batch) : null;
  const recommendation = buildRecommendation({ batch, device, latest: reading, settings, stirInfo, stage });
  return { reading, status, stirInfo, stage, recommendation, counters: nextDayCounters(device) };
}

export async function recordDepositFromSession(session, weightKg, source) {
  if (!session || session.status !== 'open') {
    throw new HttpError(409, 'Deposit session is no longer open');
  }
  if (new Date(session.expiresAt).getTime() < Date.now()) {
    session.status = 'expired';
    await session.save();
    throw new HttpError(409, 'Deposit session expired. Start a new deposit.');
  }
  const batch = await Batch.findOne({ societyId: session.societyId, batchId: session.batchId }).lean();
  if (!batch || batch.harvest) {
    throw new HttpError(409, 'The batch for this deposit is no longer open');
  }
  const dep = await Deposit.create({
    societyId: session.societyId,
    householdId: session.householdId,
    batchId: session.batchId,
    weightKg: round(weightKg, 2),
    deviceId: session.deviceId,
    timestamp: new Date(),
    status: 'pending',
    source,
    sessionId: session._id,
  });
  session.status = 'completed';
  session.completedAt = new Date();
  session.depositId = dep._id;
  await session.save();

  await Batch.updateOne({ _id: batch._id }, { $inc: { startingWeightKg: round(weightKg, 2) } });

  await notifyRole(session.societyId, ['operator'], {
    type: 'deposit',
    title: 'New deposit awaiting verification',
    body: `${round(weightKg, 2)} kg recorded in batch ${session.batchId}.`,
    link: '/app/deposits',
  });
  return dep;
}

export { evaluateReadingAlerts };
