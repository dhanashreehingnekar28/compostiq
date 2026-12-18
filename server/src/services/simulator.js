import { config } from '../config.js';
import { Batch, Device } from '../models.js';
import { clamp, round } from '../utils.js';
import { processReading } from './operations.js';

let timer = null;
let running = false;

function initialSimState(stage, batch) {
  if (stage === 'Active') return { temp: 47.5, moisture: 50, weightKg: batch.startingWeightKg || 0 };
  if (stage === 'Curing') return { temp: 38, moisture: 46, weightKg: batch.startingWeightKg || 0 };
  return { temp: 31, moisture: 42, weightKg: batch.startingWeightKg || 0 };
}

function noise(scale) {
  return (Math.random() * 2 - 1) * scale;
}

async function tickDevice(device) {
  const batch = await Batch.findOne({ societyId: device.societyId, deviceId: device.deviceId, harvest: null }).sort({ date: -1 });
  if (!batch) return;
  const bound = device.simState?.boundBatchId ? String(device.simState.boundBatchId) : '';
  let state = { temp: device.simState?.temp ?? 48, moisture: device.simState?.moisture ?? 50 };
  if (bound !== String(batch._id)) {
    const init = initialSimState(batch.stage, batch);
    state = { temp: init.temp, moisture: init.moisture };
    device.simState.boundBatchId = batch._id;
  }

  if (batch.stage === 'Active') {
    state.temp = clamp(state.temp + 0.04 * (51 - state.temp) + noise(0.35), 34, 63);
    // Slow drying drift: a spray boost stays visible long enough for an operator to act.
    state.moisture = clamp(state.moisture - 0.018 + noise(0.1), 25, 68);
  } else if (batch.stage === 'Curing') {
    state.temp = clamp(state.temp + 0.06 * (34 - state.temp) + noise(0.25), 22, 55);
    state.moisture = clamp(state.moisture + 0.03 * (43 - state.moisture) + noise(0.12), 28, 65);
  } else {
    // Ready for Harvest: batch is drying and cooling while waiting for inspection.
    state.temp = clamp(state.temp + 0.08 * (29 - state.temp) + noise(0.2), 18, 45);
    state.moisture = clamp(state.moisture + 0.05 * (41 - state.moisture) + noise(0.12), 30, 60);
  }

  device.simState.temp = round(state.temp, 2);
  device.simState.moisture = round(state.moisture, 2);
  const expectedWeight = Math.max(0, Number(batch.startingWeightKg || 0) + Number(batch.dryMaterialAddedKg || 0));
  const weightKg = round(Math.max(0, expectedWeight + noise(0.025)), 2);

  await processReading({
    device,
    batch,
    data: {
      temperature: round(state.temp, 1),
      moisture: round(state.moisture, 1),
      weightKg,
      fault: null,
    },
    source: 'simulated',
  });
}

export async function simulatorTick() {
  if (running) return;
  running = true;
  try {
    const devices = await Device.find({ simulation: true, active: true });
    for (const device of devices) {
      try {
        await tickDevice(device);
      } catch (err) {
        if (config.nodeEnv !== 'test') console.error('[simulator] device error', device.deviceId, err.message);
      }
    }
  } finally {
    running = false;
  }
}

export function startSimulator() {
  if (!config.enableSimulator) return () => {};
  if (timer) return () => clearInterval(timer);
  timer = setInterval(() => {
    simulatorTick().catch((err) => {
      if (config.nodeEnv !== 'test') console.error('[simulator] tick failed', err.message);
    });
  }, config.simulationIntervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return () => {
    clearInterval(timer);
    timer = null;
  };
}
