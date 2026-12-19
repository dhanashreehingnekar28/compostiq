import mongoose from 'mongoose';
import { config } from './config.js';
import { connectDb } from './db.js';
import { createApp } from './app.js';
import { ensureSeeded } from './seed.js';
import { startSimulator } from './services/simulator.js';
import { startAutoStir } from './services/stirring.js';

async function main() {
  await connectDb();
  if (config.autoSeed) {
    try {
      const result = await ensureSeeded();
      if (result.seeded) console.log('[seed] Demo data seeded automatically.');
    } catch (err) {
      console.error('[seed] Auto-seed failed:', err.message);
    }
  }
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`CompostIQ API listening on http://localhost:${config.port} (env=${config.nodeEnv}, demoMode=${config.demoMode}, simulator=${config.enableSimulator})`);
  });
  const stopSimulator = startSimulator();
  const stopAutoStir = startAutoStir();

  const shutdown = async (signal) => {
    console.log(`\n[server] ${signal} received, shutting down...`);
    stopSimulator();
    stopAutoStir();
    server.close(async () => {
      await mongoose.disconnect().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 4000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[server] failed to start:', err);
  process.exit(1);
});
