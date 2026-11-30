import { Router } from 'express';

const DEFAULT_TIMEOUT_MS = 2000;

export function createHealthRouter({ db, readinessTimeoutMs = DEFAULT_TIMEOUT_MS }) {
  const router = Router();

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Liveness only says the process can answer, so it must not depend on other services.
  router.get('/live', (req, res) => {
    res.json({ status: 'ok' });
  });

  // Readiness says whether this instance should receive traffic.
  router.get('/ready', async (req, res) => {
    try {
      await withTimeout(db.$queryRaw`SELECT 1`, readinessTimeoutMs);
      res.json({ status: 'ok' });
    } catch (error) {
      // Details go to the log only: the response must not describe the database.
      req.log.error({ err: error }, 'readiness check failed');
      res.status(503).json({ status: 'unavailable' });
    }
  });

  return router;
}

async function withTimeout(promise, milliseconds) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('database check timed out')), milliseconds);
  });

  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
