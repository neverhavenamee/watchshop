import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/lib/logger.js';

function buildApp() {
  const lines = [];
  const logger = createLogger({
    level: 'info',
    destination: { write: (line) => lines.push(line) },
  });

  return { app: createApp({ logger }), lines };
}

describe('GET /api/health/live', () => {
  it('reports that the process is alive without being cached', async () => {
    const { app } = buildApp();

    const response = await request(app).get('/api/health/live');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers).not.toHaveProperty('x-powered-by');
  });
});

describe('unknown routes', () => {
  it('return a JSON 404', async () => {
    const { app } = buildApp();

    const response = await request(app).get('/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'Not found' });
  });
});

describe('request logging', () => {
  it('redacts credentials sent by the client', async () => {
    const { app, lines } = buildApp();

    await request(app)
      .get('/api/health/live')
      .set('Authorization', 'Bearer test-token-value')
      .set('Cookie', 'sid=test-cookie-value');

    const output = lines.join('');
    expect(output).toContain('request completed');
    expect(output).toContain('[REDACTED]');
    expect(output).not.toContain('test-token-value');
    expect(output).not.toContain('test-cookie-value');
  });

  it('redacts cookies set by the server', () => {
    const lines = [];
    const logger = createLogger({
      level: 'info',
      destination: { write: (line) => lines.push(line) },
    });

    logger.info({ res: { headers: { 'set-cookie': 'sid=test-cookie-value' } } }, 'response');

    expect(lines.join('')).not.toContain('test-cookie-value');
  });
});
