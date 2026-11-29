import { randomBytes } from 'node:crypto';
import express from 'express';
import { pinoHttp } from 'pino-http';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../src/lib/logger.js';
import { createTokenService } from '../src/lib/tokens.js';
import { createAuthenticate } from '../src/middleware/authenticate.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requireRole } from '../src/middleware/require-role.js';

const secret = randomBytes(32).toString('hex');
const tokens = createTokenService({ secret, ttlSeconds: 600 });
const claims = { issuer: 'watchshop-api', audience: 'watchshop-web', subject: '1' };

// A route that only admins may use, protected the same way real admin routes are.
function buildApp(user) {
  const findUnique = vi.fn(async () => user);
  const app = express();
  app.use(pinoHttp({ logger: createLogger({ level: 'silent' }) }));
  app.get(
    '/admin',
    createAuthenticate({ db: { user: { findUnique } }, tokens }),
    requireRole('ADMIN'),
    (req, res) => res.json({ ok: true }),
  );
  app.use(errorHandler);

  return { app, findUnique };
}

const getAdmin = (app, authorization) => {
  const req = request(app).get('/admin');
  return authorization ? req.set('Authorization', authorization) : req;
};

describe('admin access', () => {
  it('allows an admin', async () => {
    const { app } = buildApp({ id: 1, role: 'ADMIN' });

    const response = await getAdmin(app, `Bearer ${tokens.sign(1)}`);

    expect(response.status).toBe(200);
  });

  it('forbids a customer', async () => {
    const { app } = buildApp({ id: 1, role: 'CUSTOMER' });

    const response = await getAdmin(app, `Bearer ${tokens.sign(1)}`);

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'Forbidden' });
  });

  it('uses the role in the database, not a role claimed by the token', async () => {
    const { app } = buildApp({ id: 1, role: 'CUSTOMER' });
    const token = jwt.sign({ role: 'ADMIN' }, secret, { ...claims, expiresIn: 600 });

    const response = await getAdmin(app, `Bearer ${token}`);

    expect(response.status).toBe(403);
  });

  it('rejects a valid token once the account no longer exists', async () => {
    const { app } = buildApp(null);

    const response = await getAdmin(app, `Bearer ${tokens.sign(1)}`);

    expect(response.status).toBe(401);
  });

  it('denies a request when the guard runs without authentication', async () => {
    const app = express();
    app.get('/admin', requireRole('ADMIN'), (req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const response = await request(app).get('/admin');

    expect(response.status).toBe(401);
  });
});

describe('token failures', () => {
  const now = () => Math.floor(Date.now() / 1000);
  const signed = (options, payload = {}, key = secret) =>
    `Bearer ${jwt.sign(payload, key, { ...claims, expiresIn: 600, ...options })}`;
  // jsonwebtoken refuses to create unsigned tokens by accident, so build one by hand.
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
    sub: '1',
    iss: claims.issuer,
    aud: claims.audience,
    iat: now(),
    exp: now() + 600,
  })}.`;

  it.each([
    ['there is no header', undefined],
    ['the scheme is not Bearer', `Basic ${tokens.sign(1)}`],
    ['the header has extra parts', `Bearer ${tokens.sign(1)} extra`],
    ['the token is garbage', 'Bearer not-a-token'],
    ['the signature uses another key', signed({}, {}, randomBytes(32).toString('hex'))],
    ['the token is unsigned', `Bearer ${unsigned}`],
    ['another algorithm was used', signed({ algorithm: 'HS512' })],
    ['the issuer is wrong', signed({ issuer: 'someone-else' })],
    ['the audience is wrong', signed({ audience: 'another-app' })],
    [
      'the token has expired',
      `Bearer ${jwt.sign({ iat: now() - 300, exp: now() - 100 }, secret, claims)}`,
    ],
    [
      'the token never expires but is old',
      `Bearer ${jwt.sign({ iat: now() - 3600 }, secret, claims)}`,
    ],
    ['the subject is not a user id', signed({ subject: 'admin' })],
  ])('returns 401 without querying users when %s', async (_case, authorization) => {
    // The user would be an admin, so only the token check can reject the request.
    const { app, findUnique } = buildApp({ id: 1, role: 'ADMIN' });

    const response = await getAdmin(app, authorization);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Authentication required' });
    expect(findUnique).not.toHaveBeenCalled();
  });
});
