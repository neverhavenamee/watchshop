import { Router } from 'express';

export const healthRouter = Router();

// Liveness only says the process can answer, so it must not depend on other services.
healthRouter.get('/live', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ status: 'ok' });
});
