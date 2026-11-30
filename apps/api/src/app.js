import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { errorHandler, notFound } from './middleware/error-handler.js';
import { createAuthRouter } from './routes/auth.js';
import { createHealthRouter } from './routes/health.js';
import { createOrdersRouter } from './routes/orders.js';
import { createProductsRouter } from './routes/products.js';

export function createApp({
  logger,
  db,
  tokens,
  readinessTimeoutMs,
  authRateLimit = 10,
  trustProxy = 0,
  corsOrigins = [],
}) {
  const app = express();

  app.disable('x-powered-by');
  // The number of proxies in front of the API. Rate limits use the client address,
  // which clients could forge if proxies that do not exist were trusted.
  app.set('trust proxy', trustProxy);
  app.use(pinoHttp({ logger }));
  app.use(helmet());

  // The web app calls the API on its own origin, so CORS stays off unless listed.
  if (corsOrigins.length > 0) {
    app.use(cors({ origin: corsOrigins }));
  }

  // Health checks come before body parsing: they take no input.
  app.use('/api/health', createHealthRouter({ db, readinessTimeoutMs }));

  app.use(express.json({ limit: '10kb' }));

  app.use('/api/auth', createAuthRouter({ db, tokens, rateLimit: authRateLimit }));
  app.use('/api/products', createProductsRouter({ db, tokens }));
  app.use('/api/orders', createOrdersRouter({ db, tokens }));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
