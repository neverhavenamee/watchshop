import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/lib/logger.js';
import { hashPassword } from '../src/lib/password.js';
import { createTokenService } from '../src/lib/tokens.js';

const password = 'a-long-test-password';
const tokens = createTokenService({ secret: randomBytes(32).toString('hex'), ttlSeconds: 600 });
let storedUser;

beforeAll(async () => {
  storedUser = {
    id: 7,
    email: 'ann@example.test',
    role: 'CUSTOMER',
    passwordHash: await hashPassword(password),
  };
});

// Returns only the selected columns, like Prisma does.
const db = {
  user: {
    findUnique: async ({ where, select }) => {
      if (where.email !== storedUser.email && where.id !== storedUser.id) {
        return null;
      }
      return Object.fromEntries(
        Object.keys(select)
          .filter((key) => key in storedUser)
          .map((key) => [key, storedUser[key]]),
      );
    },
  },
};

function buildApp() {
  return createApp({ logger: createLogger({ level: 'silent' }), db, tokens });
}

const login = (body) => request(buildApp()).post('/api/auth/login').send(body);

describe('POST /api/auth/login', () => {
  it('returns an expiring token that carries no personal data', async () => {
    const response = await login({ email: 'ANN@example.test', password });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 600 });
    expect(response.body.user).not.toHaveProperty('passwordHash');
    const payload = jwt.decode(response.body.token);
    expect(Object.keys(payload).sort()).toEqual(['aud', 'exp', 'iat', 'iss', 'sub']);
    expect(payload.exp - payload.iat).toBe(600);
  });

  it.each([
    ['the password is wrong', { email: 'ann@example.test', password: 'wrong-test-password' }],
    ['the email is unknown', { email: 'nobody@example.test', password }],
  ])('gives the same answer when %s', async (_case, body) => {
    const response = await login(body);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ error: 'Invalid email or password' });
  });
});

describe('GET /api/auth/me', () => {
  it('returns the current user for a token from login', async () => {
    const { body } = await login({ email: 'ann@example.test', password });

    const response = await request(buildApp())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${body.token}`);

    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({ id: 7, email: 'ann@example.test', role: 'CUSTOMER' });
  });

  it('requires a token', async () => {
    const response = await request(buildApp()).get('/api/auth/me');

    expect(response.status).toBe(401);
    expect(response.headers['www-authenticate']).toBe('Bearer');
  });
});
