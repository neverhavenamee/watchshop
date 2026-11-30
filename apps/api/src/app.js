import express from 'express';
import { pinoHttp } from 'pino-http';
import { healthRouter } from './routes/health.js';

export function createApp({ logger }) {
  const app = express();

  app.disable('x-powered-by');
  app.use(pinoHttp({ logger }));

  app.use('/api/health', healthRouter);

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}
