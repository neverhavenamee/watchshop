import bcrypt from 'bcrypt';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/lib/logger.js';

const validBody = {
  email: '  Ann@Example.test ',
  password: 'a-long-test-password',
  firstName: 'Ann',
  lastName: 'Tester',
};

function buildApp(create = vi.fn(async () => ({ id: 1, email: 'ann@example.test' }))) {
  const app = createApp({ logger: createLogger({ level: 'silent' }), db: { user: { create } } });

  return { app, create };
}

describe('POST /api/auth/register', () => {
  it('creates a customer with a hashed password and a normalized email', async () => {
    const { app, create } = buildApp();

    const response = await request(app).post('/api/auth/register').send(validBody);

    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    const { data, select } = create.mock.calls[0][0];
    expect(data.email).toBe('ann@example.test');
    expect(data.role).toBe('CUSTOMER');
    expect(data).not.toHaveProperty('password');
    expect(await bcrypt.compare(validBody.password, data.passwordHash)).toBe(true);
    expect(select).not.toHaveProperty('passwordHash');
  });

  it.each([
    ['chooses a role', { role: 'ADMIN' }, ''],
    ['has a short password', { password: 'short' }, 'password'],
    ['has a password longer than 72 bytes', { password: 'é'.repeat(37) }, 'password'],
    ['has an invalid email', { email: 'not-an-email' }, 'email'],
    ['has a blank name', { firstName: '   ' }, 'firstName'],
  ])('rejects a request that %s', async (_case, overrides, field) => {
    const { app, create } = buildApp();

    const response = await request(app)
      .post('/api/auth/register')
      .send({ ...validBody, ...overrides });

    expect(response.status).toBe(400);
    expect(response.body.details.map((detail) => detail.field)).toContain(field);
    expect(create).not.toHaveBeenCalled();
  });

  it('reports a duplicate email as a conflict', async () => {
    const { app } = buildApp(
      vi.fn(async () => {
        throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
      }),
    );

    const response = await request(app).post('/api/auth/register').send(validBody);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'Email is already registered' });
  });
});
