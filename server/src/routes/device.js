import express from 'express';
import { Alert, Batch, DepositSession, Device } from '../models.js';
import { sha256 } from '../middleware.js';
import { HttpError, asyncHandler, isValidId, round } from '../utils.js';
import { getSettings, writeAudit } from '../services/core.js';
import { processReading, recordDepositFromSession } from '../services/operations.js';

const router = express.Router();

/**
 * Devices authenticate with per-device credentials:
 *   x-device-id: GM-BIN-01
 *   x-device-key: ciq_...   (shown once at registration / rotation; only the SHA-256 hash is stored)
 */
export const deviceAuth = asyncHandler(async (req, _res, next) => {
  const deviceId = String(req.headers['x-device-id'] || '').trim();
  const key = String(req.headers['x-device-key'] || '').trim();
  if (!deviceId || !key) throw new HttpError(401, 'Device credentials are required');
  const device = await Device.findOne({ deviceId, active: true });
  if (!device) throw new HttpError(401, 'Unknown or inactive device');
  if (device.apiKeyHash !== sha256(key)) throw new HttpError(401, 'Invalid device key');
  req.device = device;
  next();
});

router.use(deviceAuth);

async function openBatch(device) {
  return Batch.findOne({ societyId: device.societyId, deviceId: device.deviceId, harvest: null }).sort({ date: -1 });
}

/* ------------------------- Deposit handshake --------------------------- */
/**
 * The app creates a short-lived deposit session when a resident starts a deposit.
 * The ESP32 polls this endpoint. When a session is open the firmware opens the lid,
 * waits for the user to place waste, reads the load cell and posts the weight to
 * POST /api/device/deposits. The server is the source of truth for the session state.
 */
router.get('/deposit-session', asyncHandler(async (req, res) => {
  const device = req.device;
  await DepositSession.updateMany({ deviceId: device.deviceId, status: 'open', expiresAt: { $lte: new Date() } }, { $set: { status: 'expired' } });
  const session = await DepositSession.findOne({ deviceId: device.deviceId, status: 'open', expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).lean();
  if (!session) return res.json({ session: null });
  res.json({
    session: {
      id: String(session._id),
      batchId: session.batchId,
      expiresAt: session.expiresAt,
      householdCode: undefined, // never expose household identifiers to the firmware payload
    },
  });
}));

router.post('/deposits', asyncHandler(async (req, res) => {
  const device = req.device;
  const sessionId = String(req.body?.sessionId || '');
  const weightKg = Number(req.body?.weightKg);
  if (!Number.isFinite(weightKg) || weightKg < 0.05 || weightKg > 40) throw new HttpError(422, 'weightKg must be between 0.05 and 40');
  if (!sessionId || !isValidId(sessionId)) throw new HttpError(422, 'A valid sessionId is required');
  const session = await DepositSession.findOne({ _id: sessionId, deviceId: device.deviceId, societyId: device.societyId });
  if (!session) throw new HttpError(404, 'Deposit session not found for this device');
  if (session.status !== 'open') throw new HttpError(409, 'Deposit session is no longer open');
  const deposit = await recordDepositFromSession(session, round(weightKg, 2), 'device');
  await writeAudit({
    actorRole: 'device',
    actorName: device.deviceId,
    actorId: device._id,
    societyId: device.societyId,
    action: 'deposit.recorded',
    targetType: 'Deposit',
    targetId: deposit._id,
    details: { weightKg: deposit.weightKg, batchId: deposit.batchId, source: 'device', deviceId: device.deviceId },
  });
  res.status(201).json({ ok: true, depositId: String(deposit._id), weightKg: deposit.weightKg, batchId: deposit.batchId });
}));

/* ----------------------------- Readings -------------------------------- */

router.post('/readings', asyncHandler(async (req, res) => {
  const device = req.device;
  const { temperature, moisture, weightKg, fault } = req.body || {};
  const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  const reading = { temperature: num(temperature), moisture: num(moisture), weightKg: num(weightKg), fault: fault ? String(fault).slice(0, 120) : null };
  for (const [k, v] of Object.entries(reading)) {
    if (k !== 'fault' && v !== null && (!Number.isFinite(v) || v < -50 || v > 500)) {
      throw new HttpError(422, `${k} is out of range`);
    }
  }
  if (reading.fault && reading.temperature === null && reading.moisture === null && reading.weightKg === null) {
    device.lastSeenAt = new Date();
    await device.save();
  }
  const batch = reading.fault && reading.temperature === null && reading.moisture === null && reading.weightKg === null ? null : await openBatch(device);
  const ts = req.body?.timestamp ? new Date(req.body.timestamp) : new Date();
  const safeTs = Number.isNaN(ts.getTime()) ? new Date() : ts;
  const saved = await processReading({ device, batch, data: reading, source: 'hardware', timestamp: safeTs });
  res.status(201).json({ ok: true, readingId: String(saved._id), batchId: batch?.batchId || null });
}));

/* ----------------------------- Commands -------------------------------- */

router.get('/commands', asyncHandler(async (req, res) => {
  const device = req.device;
  const now = new Date();
  for (const cmd of device.commands) {
    if (cmd.status === 'pending' && cmd.expiresAt && cmd.expiresAt.getTime() < now.getTime()) {
      cmd.status = 'failed';
      cmd.detail = 'Expired before the device polled it';
      cmd.completedAt = now;
    }
  }
  const pending = device.commands.filter((c) => c.status === 'pending');
  for (const cmd of pending) {
    cmd.status = 'sent';
    cmd.sentAt = now;
  }
  await device.save();
  res.json({
    emergencyStop: device.emergencyStop,
    commands: pending.map((c) => ({
      commandId: c.commandId,
      type: c.type,
      payload: c.payload || {},
      expiresAt: c.expiresAt,
    })),
  });
}));

router.post('/commands/:commandId/ack', asyncHandler(async (req, res) => {
  const device = req.device;
  const cmd = device.commands.find((c) => c.commandId === String(req.params.commandId));
  if (!cmd) throw new HttpError(404, 'Command not found');
  if (!['pending', 'sent'].includes(cmd.status)) throw new HttpError(409, `Command is already ${cmd.status}`);
  const status = req.body?.status === 'failed' ? 'failed' : 'executed';
  const detail = String(req.body?.detail || '').slice(0, 240);
  const now = new Date();
  cmd.status = status;
  cmd.detail = detail;
  cmd.completedAt = now;
  await device.save();

  const batch = await openBatch(device);
  if (batch && status === 'executed') {
    const settings = await getSettings();
    if (cmd.type === 'stir') {
      device.lastStirAt = now;
      await device.save();
      await Alert.updateMany(
        { deviceId: device.deviceId, type: 'stirring_due', status: { $in: ['open', 'acknowledged'] } },
        { $set: { status: 'resolved', resolvedByName: 'Device (stir executed)', resolvedAt: now } }
      );
      batch.events.push({ type: 'stir', title: 'Stir executed by device', at: now, byName: device.deviceId, data: { commandId: cmd.commandId, durationSec: cmd.payload?.durationSec ?? settings.motorRunSeconds, detail } });
      await batch.save();
    } else if (cmd.type === 'spray') {
      batch.events.push({ type: 'spray_executed', title: `Device reports spray executed: ${cmd.payload?.litres ?? '?'} L`, at: now, byName: device.deviceId, data: { commandId: cmd.commandId, litres: cmd.payload?.litres, detail } });
      await batch.save();
    }
  } else if (batch && status === 'failed') {
    if (cmd.type === 'spray' || cmd.type === 'stir') {
      batch.events.push({ type: 'command_failed', title: `${cmd.type === 'stir' ? 'Stir' : 'Spray'} command failed on device`, at: now, byName: device.deviceId, data: { commandId: cmd.commandId, detail } });
      await batch.save();
    }
  }
  await writeAudit({
    actorRole: 'device',
    actorName: device.deviceId,
    societyId: device.societyId,
    action: 'device_command_ack',
    targetType: 'Device',
    targetId: device.deviceId,
    details: { commandId: cmd.commandId, type: cmd.type, status, detail },
  });
  res.json({ ok: true, commandId: cmd.commandId, status });
}));

router.post('/heartbeat', asyncHandler(async (req, res) => {
  const device = req.device;
  if (typeof req.body?.firmware === 'string' && req.body.firmware.trim()) {
    device.firmware = req.body.firmware.trim().slice(0, 60);
  }
  if (!device.lastSeenAt || Date.now() - new Date(device.lastSeenAt).getTime() > 15000) {
    // Do not fake a sensor reading; only track liveness separately.
  }
  await device.save();
  res.json({ ok: true, serverTime: new Date(), emergencyStop: device.emergencyStop, batch: (await openBatch(device))?.batchId || null });
}));

export default router;
