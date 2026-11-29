import express from 'express';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}
