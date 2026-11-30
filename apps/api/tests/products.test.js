import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/lib/logger.js';
import { createTokenService } from '../src/lib/tokens.js';

const tokens = createTokenService({ secret: randomBytes(32).toString('hex'), ttlSeconds: 600 });

const product = {
  name: 'Test Diver',
  brand: 'Testbrand',
  description: 'A watch used in tests.',
  movement: 'AUTOMATIC',
  gender: 'UNISEX',
  waterResistanceM: 100,
};
const variant = {
  sku: 'TEST-001',
  caseSizeMm: '40.5',
  strapMaterial: 'steel',
  strapColor: 'silver',
  price: '1500000.50',
  stock: 3,
};

// Every database method is a spy, so a test can prove that nothing was touched.
function buildApp(role) {
  const db = {
    user: { findUnique: vi.fn(async () => (role ? { id: 1, role } : null)) },
    product: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      findUnique: vi.fn(async () => null),
      create: vi.fn(async () => ({ id: 5 })),
      update: vi.fn(async () => ({ id: 5 })),
      delete: vi.fn(async () => ({ id: 5 })),
    },
    productVariant: {
      create: vi.fn(async () => ({ id: 9 })),
      update: vi.fn(async () => ({ id: 9 })),
      delete: vi.fn(async () => ({ id: 9 })),
    },
  };
  const app = createApp({ logger: createLogger({ level: 'silent' }), db, tokens });
  const writes = () =>
    [db.product, db.productVariant].flatMap((model) =>
      [model.create, model.update, model.delete].flatMap((spy) => spy?.mock.calls ?? []),
    );

  return { app, db, writes };
}

const writeRoutes = [
  ['post', '/api/products', product],
  ['patch', '/api/products/5', { name: 'Renamed' }],
  ['delete', '/api/products/5'],
  ['post', '/api/products/5/variants', variant],
  ['patch', '/api/products/5/variants/9', { stock: 1 }],
  ['delete', '/api/products/5/variants/9'],
];

const send = (app, method, path, body, role) => {
  const req = request(app)[method](path);
  if (role) {
    req.set('Authorization', `Bearer ${tokens.sign(1)}`);
  }
  return req.send(body);
};

describe('catalog write authorization', () => {
  it.each(writeRoutes)('%s %s rejects anonymous users', async (method, path, body) => {
    const { app, writes } = buildApp();

    const response = await send(app, method, path, body);

    expect(response.status).toBe(401);
    expect(writes()).toEqual([]);
  });

  it.each(writeRoutes)('%s %s forbids customers', async (method, path, body) => {
    const { app, writes } = buildApp('CUSTOMER');

    const response = await send(app, method, path, body, 'CUSTOMER');

    expect(response.status).toBe(403);
    expect(writes()).toEqual([]);
  });

  it.each(writeRoutes)('%s %s allows admins', async (method, path, body) => {
    const { app, writes } = buildApp('ADMIN');

    const response = await send(app, method, path, body, 'ADMIN');

    expect(response.status).toBeLessThan(300);
    expect(writes()).toHaveLength(1);
  });

  it('does not tell anonymous users which fields are valid', async () => {
    const response = await send(buildApp().app, 'post', '/api/products', {});

    expect(response.status).toBe(401);
    expect(response.body).not.toHaveProperty('details');
  });
});

describe('catalog write validation', () => {
  it.each([
    ['an unknown field', 'post', '/api/products', { ...product, id: 99 }],
    [
      'a javascript image URL',
      'post',
      '/api/products',
      { ...product, imageUrl: 'javascript:alert(1)' },
    ],
    [
      'a plain http image URL',
      'post',
      '/api/products',
      { ...product, imageUrl: 'http://a.test/x.png' },
    ],
    ['an unknown movement', 'post', '/api/products', { ...product, movement: 'SPRING' }],
    ['an empty update', 'patch', '/api/products/5', {}],
    ['an update of the id', 'patch', '/api/products/5', { id: 6 }],
    ['a negative price', 'post', '/api/products/5/variants', { ...variant, price: '-1' }],
    ['a numeric price', 'post', '/api/products/5/variants', { ...variant, price: 1500000 }],
    [
      'a price too large',
      'post',
      '/api/products/5/variants',
      { ...variant, price: '1000000000000' },
    ],
    ['a negative stock', 'patch', '/api/products/5/variants/9', { stock: -1 }],
    ['a fractional stock', 'patch', '/api/products/5/variants/9', { stock: 1.5 }],
    ['moving a variant', 'patch', '/api/products/5/variants/9', { productId: 6 }],
    ['an invalid SKU', 'post', '/api/products/5/variants', { ...variant, sku: 'bad sku' }],
  ])('rejects %s', async (_case, method, path, body) => {
    const { app, writes } = buildApp('ADMIN');

    const response = await send(app, method, path, body, 'ADMIN');

    expect(response.status).toBe(400);
    expect(writes()).toEqual([]);
  });
});

describe('public catalog', () => {
  it('needs no token and applies default paging', async () => {
    const { app, db } = buildApp();

    const response = await request(app).get('/api/products');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ items: [], page: 1, pageSize: 20, total: 0 });
    expect(db.product.findMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 20 });
  });

  it.each(['pageSize=51', 'page=0', 'movement=SPRING', 'brand=a&brand=b', 'orderBy=price'])(
    'rejects the query %s',
    async (query) => {
      const { app, db } = buildApp();

      const response = await request(app).get(`/api/products?${query}`);

      expect(response.status).toBe(400);
      expect(db.product.findMany).not.toHaveBeenCalled();
    },
  );

  it.each(['abc', '0', '-1', '1.5', '99999999999'])(
    'returns 404 without querying for the id %s',
    async (id) => {
      const { app, db } = buildApp();

      const response = await request(app).get(`/api/products/${id}`);

      expect(response.status).toBe(404);
      expect(db.product.findUnique).not.toHaveBeenCalled();
    },
  );
});
