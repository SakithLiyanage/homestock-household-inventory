import { timingSafeEqual } from 'node:crypto';
import cors from 'cors';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { pinoHttp } from 'pino-http';
import { env } from './config/env';
import { generalLimit, missing, onError } from './middleware/index';
import { unauthorized } from './utils/errors';
import { authRoutes, householdRoutes, userRoutes } from './routes/account';
import {
  analyticsRoutes, batchRoutes, budgetRoutes, consumptionRoutes, expenseRoutes, fileRoutes, inventoryRoutes, notificationRoutes,
  productRoutes, shoppingRoutes, syncRoutes, wasteRoutes,
} from './routes/data';
import { runDigests } from './services/notificationService';
import { logger } from './utils/logger';

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');
  app.use(helmet());
  const origins = env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  app.use(cors({ origin: origins.length ? origins : false }));
  if (env.NODE_ENV !== 'test') app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === '/health' }, serializers: { // `hops` is what TRUST_PROXY has to be; the addresses themselves are not logged.
    req: (r) => ({ method: r.method, url: r.url, hops: String(r.headers['x-forwarded-for'] ?? '').split(',').filter(Boolean).length }), res: (r) => ({ status: r.statusCode }) } }));

  app.get('/health', (_req, res) => {
    const ok = mongoose.connection.readyState === 1;
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'database unavailable' });
  });

  app.use(generalLimit);
  if (env.CRON_SECRET) {
    const expected = Buffer.from(`Bearer ${env.CRON_SECRET}`);
    app.get('/internal/digest', async (req, res) => {
      const given = Buffer.from(req.headers.authorization ?? '');
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw unauthorized();
      res.json({ households: await runDigests() });
    });
  }
  app.use(express.json({ limit: '1mb' }));

  const v1 = Router();
  v1.use('/auth', authRoutes);
  v1.use('/users', userRoutes);
  v1.use('/households', householdRoutes);
  v1.use('/products', productRoutes);
  v1.use('/inventory', inventoryRoutes);
  v1.use('/batches', batchRoutes);
  v1.use('/consumption', consumptionRoutes);
  v1.use('/expenses', expenseRoutes);
  v1.use('/shopping-lists', shoppingRoutes);
  v1.use('/notifications', notificationRoutes);
  v1.use('/analytics', analyticsRoutes);
  v1.use('/budgets', budgetRoutes);
  v1.use('/waste', wasteRoutes);
  v1.use('/sync', syncRoutes);
  v1.use('/files', fileRoutes);
  app.use('/api/v1', v1);
  app.use(missing);
  app.use(onError);
  return app;
}
