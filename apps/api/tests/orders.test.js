import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/lib/logger.js';
import { createTokenService } from '../src/lib/tokens.js';
import { transitions } from '../src/services/order-history.js';

const tokens = createTokenService({ secret: randomBytes(32).toString('hex'), ttlSeconds: 600 });

function buildApp(user = { id: 3, role: 'CUSTOMER' }) {
  const db = {
    user: { findUnique: vi.fn(async () => user) },
    order: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      findFirst: vi.fn(async () => null),
    },
    $transaction: vi.fn(async () => ({ id: 1, status: 'PENDING' })),
  };
  const app = createApp({ logger: createLogger({ level: 'silent' }), db, tokens });

  return { app, db };
}

const authorized = (req) => req.set('Authorization', `Bearer ${tokens.sign(3)}`);

describe('order authorization', () => {
  it.each([
    ['get', '/api/orders'],
    ['get', '/api/orders/1'],
    ['post', '/api/orders'],
    ['patch', '/api/orders/1/status'],
  ])('%s %s requires a token', async (method, path) => {
    const { app, db } = buildApp();

    const response = await request(app)[method](path).send({});

    expect(response.status).toBe(401);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.order.findMany).not.toHaveBeenCalled();
  });

  it('limits a customer to their own orders', async () => {
    const { app, db } = buildApp();

    await authorized(request(app).get('/api/orders'));
    await authorized(request(app).get('/api/orders/8'));

    expect(db.order.findMany.mock.calls[0][0].where).toEqual({ userId: 3 });
    expect(db.order.count.mock.calls[0][0].where).toEqual({ userId: 3 });
    expect(db.order.findFirst.mock.calls[0][0].where).toEqual({ id: 8, userId: 3 });
  });

  it('treats an unknown role like a customer', async () => {
    const { app, db } = buildApp({ id: 3, role: 'SOMETHING_NEW' });

    await authorized(request(app).get('/api/orders'));

    expect(db.order.findMany.mock.calls[0][0].where).toEqual({ userId: 3 });
  });

  it('lets an admin see every order', async () => {
    const { app, db } = buildApp({ id: 3, role: 'ADMIN' });

    await authorized(request(app).get('/api/orders'));

    expect(db.order.findMany.mock.calls[0][0].where).toEqual({});
  });

  it('forbids a customer from changing a status', async () => {
    const { app, db } = buildApp();

    const response = await authorized(request(app).patch('/api/orders/1/status')).send({
      status: 'DELIVERED',
    });

    expect(response.status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe('order validation', () => {
  const line = { variantId: 1, quantity: 1 };

  it.each([
    ['no items', { items: [] }],
    [
      'too many lines',
      { items: Array.from({ length: 21 }, (_, i) => ({ ...line, variantId: i + 1 })) },
    ],
    ['the same variant twice', { items: [line, line] }],
    ['a zero quantity', { items: [{ ...line, quantity: 0 }] }],
    ['a negative quantity', { items: [{ ...line, quantity: -1 }] }],
    ['too large a quantity', { items: [{ ...line, quantity: 11 }] }],
    ['a fractional quantity', { items: [{ ...line, quantity: 1.5 }] }],
    ['a price chosen by the client', { items: [{ ...line, unitPrice: '1' }] }],
    ['a total chosen by the client', { items: [line], totalPrice: '1' }],
    ['another user as owner', { items: [line], userId: 99 }],
  ])('rejects an order with %s', async (_case, body) => {
    const { app, db } = buildApp();

    const response = await authorized(request(app).post('/api/orders')).send(body);

    expect(response.status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe('status transitions', () => {
  it('allows only the documented changes', () => {
    expect(transitions).toEqual({
      PENDING: ['PROCESSING', 'CANCELLED'],
      PROCESSING: ['SHIPPED', 'CANCELLED'],
      SHIPPED: ['DELIVERED'],
      DELIVERED: [],
      CANCELLED: [],
    });
  });
});
