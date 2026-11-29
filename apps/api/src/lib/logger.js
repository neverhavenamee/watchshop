import { pino } from 'pino';

// Headers that carry credentials must never reach the logs.
const redactPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];

export function createLogger({ level, destination }) {
  return pino({ level, redact: { paths: redactPaths, censor: '[REDACTED]' } }, destination);
}
