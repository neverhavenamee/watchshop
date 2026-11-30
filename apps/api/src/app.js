import express from 'express';
import { pinoHttp } from 'pino-http';
import { createHealthRouter } from './routes/health.js';

export function createApp({ logger, db, readinessTimeoutMs }) {
  const app = express();

  app.disable('x-powered-by');
  app.use(pinoHttp({ logger }));

  app.use('/api/health', createHealthRouter({ db, readinessTimeoutMs }));

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}
