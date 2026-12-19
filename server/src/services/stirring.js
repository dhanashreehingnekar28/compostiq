import crypto from 'node:crypto';
import { Alert, Batch, Device, SensorReading, Society } from '../models.js';
import { config } from '../config.js';
import { clamp, round } from '../utils.js';
import { computeDeviceStatus, getSettings, getStirInfo, isAutoStirEnabled, nextDayCounters, writeAudit } from './core.js';
import { createAlertIfNew, processReading } from './operations.js';

const AUTO_ACTOR_NAME = 'System (auto)';

/**
 * Shared interlock check for manual and automatic stirring.
 * Returns a plain-language reason when a stir must not run, otherwise null.
 * The ESP32 firmware additionally refuses to run the motor when its lid switch is open;
 * the server only queues the command for hardware units.
 */
export function stirBlockReason({ device, batch, settings, latest = null, now = new Date() }) {
  if (device.emergencyStop) return 'Emergency stop is active. Reset it after inspecting the unit.';
  if (!batch) return 'No open batch on this unit.';
  if (batch.harvest || batch.stage === 'Ready for Harvest') {
    return 'This batch is at Ready for Harvest and should not be stirred.';
  }
  const counters = nextDayCounters(device);
  if (counters.stirCount >= settings.motorDailyLimit) {
    return `Daily stir limit reached (${settings.motorDailyLimit} per day).`;
  }
  if (latest?.fault) {
    return `Sensor fault reported: ${latest.fault}. Treat readings as unreliable until cleared.`;
  }
  const pendingStir = (device.commands || []).some((c) => {
    if (c.type !== 'stir' || c.status !== 'pending') return false;
    return !c.expiresAt || new Date(c.expiresAt).getTime() > now.getTime();
  });
  if (pendingStir) return 'A stir command is already pending for this unit.';
  if (!device.simulation) {
    const status = computeDeviceStatus(device, latest);
    if (status.code !== 'online') {
      return `Unit is not online (${status.label.toLowerCase()}); a hardware stir command cannot be delivered.`;
    }
  }
  return null;
}

/**
 * Runs one stir. Shared by the manual operator endpoint and the automatic scheduler so
 * both paths apply the same limits, batch log entries, alerts and audit records.
 */
export async function performStir({
  device,
  batch,
  settings,
  actor = null,
  automatic = false,
  req = null,
  now = new Date(),
}) {
  const actorId = automatic ? null : actor?._id || null;
  const actorName = automatic ? AUTO_ACTOR_NAME : actor?.name || 'Operator';
  const actorRole = automatic ? 'system' : actor?.role || 'operator';
  const counters = nextDayCounters(device);
  const commandId = crypto.randomBytes(8).toString('hex');
  counters.stirCount += 1;
  device.counters = counters;
  const simulated = Boolean(device.simulation);
  let reading = null;

  if (simulated) {
    if (!device.simState || !device.simState.boundBatchId || String(device.simState.boundBatchId) !== String(batch._id)) {
      device.simState = { temp: 48, moisture: 50, boundBatchId: batch._id };
    }
    device.simState.temp = round(clamp((device.simState.temp ?? 48) + 2.2, 20, 68), 2);
    device.simState.moisture = round(clamp((device.simState.moisture ?? 50) - 1.0, 20, 75), 2);
    device.lastStirAt = now;
    const weightKg = round(Math.max(0, Number(batch.startingWeightKg || 0) + Number(batch.dryMaterialAddedKg || 0)), 2);
    reading = await processReading({
      device,
      batch,
      data: {
        temperature: round(device.simState.temp, 1),
        moisture: round(device.simState.moisture, 1),
        weightKg,
      },
      source: 'simulated',
      timestamp: now,
    });
    batch.events.push({
      type: 'stir',
      title: `${automatic ? 'Automatic' : 'Manual'} stir completed (max ${settings.motorRunSeconds} s)`,
      at: now,
      by: actorId,
      byName: actorName,
      data: {
        simulated: true,
        automatic,
        durationLimitSec: settings.motorRunSeconds,
        temperatureAfter: reading.temperature,
        moistureAfter: reading.moisture,
      },
    });
    await batch.save();
  } else {
    device.commands.push({
      commandId,
      type: 'stir',
      payload: { durationSec: settings.motorRunSeconds },
      status: 'pending',
      createdBy: actorId,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 2 * 60 * 1000),
    });
    await device.save();
    batch.events.push({
      type: 'stir_queued',
      title: `${automatic ? 'Automatic stir' : 'Stir'} command queued (max ${settings.motorRunSeconds} s)`,
      at: now,
      by: actorId,
      byName: actorName,
      data: { simulated: false, automatic, commandId, durationLimitSec: settings.motorRunSeconds },
    });
    await batch.save();
  }

  // A completed stir satisfies any open stirring-due alert. A queued hardware stir resolves
  // any "automatic stir blocked" alert immediately, because the blocker has been cleared.
  if (simulated) {
    await Alert.updateMany(
      { deviceId: device.deviceId, type: 'stirring_due', status: { $in: ['open', 'acknowledged'] } },
      { $set: { status: 'resolved', resolvedBy: actorId, resolvedByName: `${actorName} (after stir)`, resolvedAt: now } }
    );
  }
  await Alert.updateMany(
    { deviceId: device.deviceId, type: 'stir_blocked', status: { $in: ['open', 'acknowledged'] } },
    { $set: { status: 'resolved', resolvedBy: actorId, resolvedByName: `${actorName} (stir scheduled)`, resolvedAt: now } }
  );

  await writeAudit({
    req,
    actorId,
    actorRole,
    actorName,
    societyId: device.societyId,
    action: 'device_command',
    targetType: 'Device',
    targetId: device.deviceId,
    details: {
      command: 'stir',
      commandId,
      simulated,
      automatic,
      batchId: batch.batchId,
      motorRunSeconds: settings.motorRunSeconds,
      dailyStirsUsed: counters.stirCount,
      dailyLimit: settings.motorDailyLimit,
    },
  });

  const fresh = await Device.findById(device._id);
  const stirInfo = getStirInfo(fresh, settings, now);
  return {
    simulated,
    queued: !simulated,
    automatic,
    commandId,
    message: simulated
      ? `${automatic ? 'Automatic stir' : 'Stir'} completed in simulation mode.`
      : `${automatic ? 'Automatic stir' : 'Stir'} command queued for the device (expires in 2 minutes).`,
    lastStirAt: fresh.lastStirAt,
    nextStirAt: stirInfo.nextStirAt,
    counters: nextDayCounters(fresh),
    reading,
  };
}

let running = false;

/**
 * One pass of the automatic stirring scheduler. For every active unit in a society
 * whose auto-stir switch is ON, with an open, stirrable batch whose interval has
 * elapsed, either run the shared stir path or raise one "Automatic stirring blocked"
 * alert per open batch with the exact reason. Societies with auto-stir OFF are skipped.
 */
export async function autoStirTick(now = new Date()) {
  if (running) return { skipped: true, stirred: 0, blocked: 0, considered: 0, skippedDisabled: 0 };
  running = true;
  const result = { considered: 0, stirred: 0, blocked: 0, skippedDisabled: 0 };
  try {
    const settings = await getSettings();
    const societies = await Society.find().select('autoStirEnabled').lean();
    const enabledBySociety = new Map(societies.map((s) => [String(s._id), isAutoStirEnabled(s)]));
    const devices = await Device.find({ active: true }).sort({ deviceId: 1 });
    for (const device of devices) {
      try {
        // Automatic stirring is switched on or off per society by its Society Administrator.
        if (!enabledBySociety.get(String(device.societyId))) {
          result.skippedDisabled += 1;
          continue;
        }
        const batch = await Batch.findOne({
          societyId: device.societyId,
          deviceId: device.deviceId,
          harvest: null,
        }).sort({ date: -1 });
        if (!batch || batch.stage === 'Ready for Harvest') continue;
        const stirInfo = getStirInfo(device, settings, now);
        if (!stirInfo.due) continue;
        result.considered += 1;

        const latest = await SensorReading.findOne({ deviceId: device.deviceId }).sort({ timestamp: -1 }).lean();
        const reason = stirBlockReason({ device, batch, settings, latest, now });
        if (reason) {
          result.blocked += 1;
          const alert = await createAlertIfNew({
            device,
            batch,
            type: 'stir_blocked',
            severity: device.emergencyStop ? 'high' : 'medium',
            title: 'Automatic stirring blocked',
            message: `Automatic stirring could not run for batch ${batch.batchId}: ${reason}`,
            data: {
              reason,
              automatic: true,
              lastStirAt: device.lastStirAt,
              nextStirAt: stirInfo.nextStirAt,
              intervalHours: settings.stirIntervalHours,
              emergencyStop: Boolean(device.emergencyStop),
              simulation: Boolean(device.simulation),
            },
          });
          if (alert) {
            await writeAudit({
              actorId: null,
              actorRole: 'system',
              actorName: AUTO_ACTOR_NAME,
              societyId: device.societyId,
              action: 'automatic_stir.blocked',
              targetType: 'Device',
              targetId: device.deviceId,
              details: { reason, batchId: batch.batchId, automatic: true },
            });
          }
          continue;
        }

        await performStir({ device, batch, settings, automatic: true, now });
        result.stirred += 1;
      } catch (err) {
        if (config.nodeEnv !== 'test') console.error('[auto-stir] device error', device.deviceId, err.message);
      }
    }
    return result;
  } finally {
    running = false;
  }
}

let timer = null;

export function startAutoStir() {
  if (timer) return () => clearInterval(timer);
  timer = setInterval(() => {
    autoStirTick().catch((err) => {
      if (config.nodeEnv !== 'test') console.error('[auto-stir] tick failed', err.message);
    });
  }, config.autoStirIntervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return () => {
    clearInterval(timer);
    timer = null;
  };
}
