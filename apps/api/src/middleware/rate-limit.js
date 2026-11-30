import { rateLimit } from 'express-rate-limit';

const WINDOW_MS = 15 * 60 * 1000;

// Counters live in memory, so every API instance counts on its own. With several
// replicas the effective limit is higher; a shared store would be needed to fix that.
export function createRateLimit({ limit, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({ error: 'Too many requests, try again later' });
    },
  });
}
