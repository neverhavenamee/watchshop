import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/lib/logger.js';

// No account exists, so every login fails.
const db = { user: { findUnique: async () => null } };
const credentials = { email: 'ann@example.test', password: 'a-long-test-password' };

function buildApp(options) {
  return createApp({ logger: createLogger({ level: 'silent' }), db, ...options });
}

describe('security headers', () => {
  it('are set on API responses', async () => {
    const response = await request(buildApp()).get('/api/health/live');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
    expect(response.headers).toHaveProperty('strict-transport-security');
    expect(response.headers).not.toHaveProperty('x-powered-by');
  });
});

describe('CORS', () => {
  const get = (app, origin) => request(app).get('/api/health/live').set('Origin', origin);

  it('is disabled by default', async () => {
    const response = await get(buildApp(), 'https://other.example.test');

    expect(response.headers).not.toHaveProperty('access-control-allow-origin');
  });

  it('allows only the listed origins', async () => {
    const app = buildApp({ corsOrigins: ['https://shop.example.test'] });

    const allowed = await get(app, 'https://shop.example.test');
    const denied = await get(app, 'https://other.example.test');

    expect(allowed.headers['access-control-allow-origin']).toBe('https://shop.example.test');
    expect(denied.headers).not.toHaveProperty('access-control-allow-origin');
  });
});

describe('rate limiting', () => {
  it.each(['/api/auth/login', '/api/auth/register'])(
    'blocks repeated attempts on %s',
    async (path) => {
      const app = buildApp({ authRateLimit: 2 });
      // An invalid body for register, so no account has to be created.
      const body = path.endsWith('login') ? credentials : {};
      const statuses = [];

      for (let attempt = 0; attempt < 3; attempt += 1) {
        statuses.push((await request(app).post(path).send(body)).status);
      }

      expect(statuses.slice(0, 2)).not.toContain(429);
      expect(statuses[2]).toBe(429);
    },
  );

  it('cannot be avoided with a forged X-Forwarded-For header', async () => {
    const app = buildApp({ authRateLimit: 1 });
    const attempt = (address) =>
      request(app).post('/api/auth/login').set('X-Forwarded-For', address).send(credentials);

    await attempt('203.0.113.1');
    const response = await attempt('203.0.113.2');

    expect(response.status).toBe(429);
    expect(response.body).toEqual({ error: 'Too many requests, try again later' });
  });
});
