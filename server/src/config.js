import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// server/src -> server/.env
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const bool = (value, fallback = false) => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const nodeEnv = process.env.NODE_ENV || 'development';
const isTest = nodeEnv === 'test';

if (!process.env.JWT_ACCESS_SECRET) {
  // Fail closed: no hard-coded fallback secret.
  throw new Error('JWT_ACCESS_SECRET is missing. Copy server/.env.example to server/.env and set a random secret.');
}

const port = Number(process.env.PORT || 5001);
const corsOrigins = (process.env.CORS_ORIGINS || `http://localhost:5174,http://localhost:${port}`)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export const config = {
  nodeEnv,
  isTest,
  port,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/compostiq',
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET,
  accessTokenTtl: process.env.ACCESS_TOKEN_TTL || '15m',
  refreshTokenDays: Number(process.env.REFRESH_TOKEN_DAYS || 7),
  corsOrigins,
  clientUrl: process.env.CLIENT_URL || `http://localhost:${port === 5001 ? 5174 : port}`,
  demoMode: bool(process.env.DEMO_MODE, false),
  enableSimulator: bool(process.env.ENABLE_SIMULATOR, false),
  autoSeed: bool(process.env.AUTO_SEED, false),
  cookieSecure: bool(process.env.COOKIE_SECURE, nodeEnv === 'production'),
  authRateLimitMax: Number(process.env.AUTH_RATE_LIMIT_MAX || 40),
  simulationIntervalMs: Number(process.env.SIMULATION_INTERVAL_MS || 5000),
  autoStirIntervalMs: Number(process.env.AUTO_STIR_INTERVAL_MS || 60000),
  seedDemoPassword: process.env.SEED_DEMO_PASSWORD || 'Demo@1234',
  // Role-based in-app assistant (OpenAI-compatible Groq endpoint). Keep the key in server/.env only.
  groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
  groqModel: (process.env.GROQ_MODEL || 'openai/gpt-oss-120b').trim(),
  groqBaseUrl: (process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, ''),
  assistantRateLimitMax: Number(process.env.ASSISTANT_RATE_LIMIT_MAX || 30),
  // Uploaded lab report attachments (PDF/PNG/JPEG metadata stored on the batch).
  labReportsDir: process.env.LAB_REPORTS_DIR || path.resolve(__dirname, '..', 'uploads', 'lab-reports'),
};
