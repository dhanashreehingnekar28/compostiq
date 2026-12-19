import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { errorHandler, notFound } from './middleware.js';
import authRouter from './routes/auth.js';
import publicRouter from './routes/public.js';
import residentRouter from './routes/resident.js';
import operatorRouter from './routes/operator.js';
import societyRouter from './routes/society.js';
import buyerRouter from './routes/buyer.js';
import platformRouter from './routes/platform.js';
import deviceRouter from './routes/device.js';
import notificationsRouter from './routes/notifications.js';
import assistantRouter from './routes/assistant.js';
import { shopRouter, cartRouter, wishlistRouter, ordersRouter } from './routes/shop.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const clientDist = path.resolve(__dirname, '..', '..', 'client', 'dist');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Behind a local dev proxy there is no trusted proxy hop; keep rate limiting keyed on the socket address.
  app.set('trust proxy', false);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (config.corsOrigins.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-csrf-token', 'x-device-id', 'x-device-key'],
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'compostiq-api', time: new Date().toISOString(), demoMode: config.demoMode });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/assistant', assistantRouter);
  app.use('/api/resident', residentRouter);
  app.use('/api/operator', operatorRouter);
  app.use('/api/society', societyRouter);
  app.use('/api/shop', shopRouter);
  app.use('/api/cart', cartRouter);
  app.use('/api/wishlist', wishlistRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/buyer', buyerRouter);
  app.use('/api/platform', platformRouter);
  app.use('/api/device', deviceRouter);
  app.use('/api', publicRouter);

  app.use('/api', notFound);

  // Serve the built client (if present) so the production build works from one port.
  if (fs.existsSync(path.join(clientDist, 'index.html'))) {
    app.use(express.static(clientDist, { index: false, maxAge: config.nodeEnv === 'production' ? '1h' : 0 }));
    app.get('*', (_req, res) => {
      res.set('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
