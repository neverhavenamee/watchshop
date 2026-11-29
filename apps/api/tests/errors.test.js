import express from 'express';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HttpError } from '../src/lib/errors.js';
import { createLogger } from '../src/lib/logger.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { validateBody } from '../src/middleware/validate.js';

// A small app with routes that exist only to trigger each kind of error.
function buildApp() {
  const lines = [];
  const logger = createLogger({
    level: 'info',
    destination: { write: (line) => lines.push(line) },
  });
  const app = express();
  app.use(pinoHttp({ logger }));
  app.use(express.json({ limit: '1kb' }));
  app.post('/echo', validateBody(z.strictObject({ name: z.string().min(2) })), (req, res) => {
    res.json(req.validatedBody);
  });
  app.get('/known', () => {
    throw new HttpError(409, 'Already exists');
  });
  app.get('/unknown', async () => {
    throw new Error('connection to db-internal-host failed');
  });
  app.use(errorHandler);

  return { app, lines };
}

describe('validateBody', () => {
  it('passes valid input to the handler', async () => {
    const response = await request(buildApp().app).post('/echo').send({ name: 'Ann' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ name: 'Ann' });
  });

  it.each([
    ['a value is invalid', { name: 'x' }],
    ['a field is unexpected', { name: 'Ann', role: 'ADMIN' }],
    ['the body is missing', undefined],
  ])('rejects the request when %s', async (_case, body) => {
    const response = await request(buildApp().app).post('/echo').send(body);

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('Invalid request');
    expect(response.body.details.length).toBeGreaterThan(0);
  });
});

describe('errorHandler', () => {
  it.each([
    ['malformed JSON', '{"password":"private-value", oops', 400, 'Malformed JSON'],
    [
      'an oversized body',
      JSON.stringify({ name: 'private-value'.repeat(200) }),
      413,
      'Request body too large',
    ],
  ])('rejects %s without echoing or logging it', async (_case, body, status, message) => {
    const { app, lines } = buildApp();

    const response = await request(app)
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send(body);

    expect(response.status).toBe(status);
    expect(response.body).toEqual({ error: message });
    expect(lines.join('')).not.toContain('private-value');
  });

  it('shows the message of an expected error', async () => {
    const response = await request(buildApp().app).get('/known');

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'Already exists' });
  });

  it('hides unexpected errors from the client but logs them', async () => {
    const { app, lines } = buildApp();

    const response = await request(app).get('/unknown');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'Internal server error' });
    expect(lines.join('')).toContain('db-internal-host');
  });
});
