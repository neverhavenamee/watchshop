import express from 'express';
import { pinoHttp } from 'pino-http';
import { errorHandler, notFound } from './middleware/error-handler.js';
import { createAuthRouter } from './routes/auth.js';
import { createHealthRouter } from './routes/health.js';

export function createApp({ logger, db, tokens, readinessTimeoutMs }) {
  const app = express();

  app.disable('x-powered-by');
  app.use(pinoHttp({ logger }));

  // Health checks come before body parsing: they take no input.
  app.use('/api/health', createHealthRouter({ db, readinessTimeoutMs }));

  app.use(express.json({ limit: '10kb' }));

  app.use('/api/auth', createAuthRouter({ db, tokens }));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
