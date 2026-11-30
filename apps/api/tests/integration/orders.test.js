import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/lib/db.js';
import { createLogger } from '../../src/lib/logger.js';
import { createTokenService } from '../../src/lib/tokens.js';

// database.test.js fails the run if CI has no database, so skipping here is safe.
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('orders with a real database', () => {
  const brand = `Otest-${process.pid}`;
  const email = (name) => `order-test-${name}-${process.pid}@example.test`;
  const tokens = createTokenService({ secret: randomBytes(32).toString('hex'), ttlSeconds: 600 });
  const users = {};
  let db;
  let app;
  let first;
  let second;

  const as = (name, method, path, body) =>
    request(app)
      [method](`/api/orders${path}`)
      .set('Authorization', `Bearer ${tokens.sign(users[name])}`)
      .send(body);
  const buy = (name, ...items) => as(name, 'post', '', { items });
  const setStatus = (id, status) => as('admin', 'patch', `/${id}/status`, { status });
  const line = (variantId, quantity = 1) => ({ variantId, quantity });
  const countStatuses = (responses) =>
    responses.reduce(
      (counts, { status }) => ({ ...counts, [status]: (counts[status] ?? 0) + 1 }),
      {},
    );
  const stock = async (id) => (await db.productVariant.findUniqueOrThrow({ where: { id } })).stock;
  const orderCount = () => db.order.count({ where: { userId: { in: Object.values(users) } } });
  const removeOrders = () =>
    db.order.deleteMany({ where: { userId: { in: Object.values(users) } } });

  beforeAll(async () => {
    db = createDb(databaseUrl);
    app = createApp({ logger: createLogger({ level: 'silent' }), db, tokens });

    for (const name of ['ann', 'bob', 'admin']) {
      const user = await db.user.create({
        data: {
          email: email(name),
          passwordHash: 'unused',
          firstName: name,
          lastName: 'Test',
          role: name === 'admin' ? 'ADMIN' : 'CUSTOMER',
        },
      });
      users[name] = user.id;
    }

    const variant = (suffix, price) => ({
      sku: `OTEST-${process.pid}-${suffix}`,
      caseSizeMm: '40',
      strapMaterial: 'steel',
      strapColor: 'black',
      price,
    });
    const product = await db.product.create({
      data: {
        brand,
        name: 'Orders',
        description: 'Used by the order tests.',
        movement: 'QUARTZ',
        gender: 'UNISEX',
        waterResistanceM: 30,
        variants: { create: [variant('A', '0.10'), variant('B', '0.20')] },
      },
      include: { variants: { orderBy: { id: 'asc' } } },
    });
    [first, second] = product.variants.map(({ id }) => id);
  });

  beforeEach(async () => {
    await removeOrders();
    await db.productVariant.update({ where: { id: first }, data: { stock: 5, price: '0.10' } });
    await db.productVariant.update({ where: { id: second }, data: { stock: 100 } });
  });

  // Cleans up even when a test fails. Orders go first because they restrict deletes.
  afterAll(async () => {
    if (!db) return;
    await removeOrders();
    await db.product.deleteMany({ where: { brand } });
    await db.user.deleteMany({ where: { id: { in: Object.values(users) } } });
    await db.$disconnect();
  });

  it('computes the total exactly and keeps the price paid', async () => {
    const { body, status } = await buy('ann', line(first, 3), line(second, 3));
    await db.productVariant.update({ where: { id: first }, data: { price: '99' } });
    const later = await as('ann', 'get', `/${body.order.id}`);

    expect(status).toBe(201);
    // 0.1 * 3 + 0.2 * 3 is not exactly 0.9 in floating point arithmetic.
    expect(body.order.totalPrice).toBe('0.9');
    expect(body.order.userId).toBe(users.ann);
    expect(later.body.order.totalPrice).toBe('0.9');
    expect(later.body.order.items.map((item) => item.unitPrice)).toContain('0.1');
  });

  it.each([
    ['has too little stock', () => line(second, 3), 409],
    ['does not exist', () => line(2_147_483_647), 404],
  ])('takes nothing when a later line %s', async (_case, badLine, expected) => {
    await db.productVariant.update({ where: { id: second }, data: { stock: 2 } });

    // The good line has the lower id, so its stock is taken before the failure.
    const response = await buy('ann', line(first, 1), badLine());

    expect(response.status).toBe(expected);
    expect(await stock(first)).toBe(5);
    expect(await stock(second)).toBe(2);
    expect(await orderCount()).toBe(0);
  });

  it('never sells more than the stock to simultaneous buyers', async () => {
    const responses = await Promise.all(
      Array.from({ length: 30 }, (_, i) => buy(i % 2 ? 'ann' : 'bob', line(first))),
    );

    expect(countStatuses(responses)).toEqual({ 201: 5, 409: 25 });
    expect(await stock(first)).toBe(0);
    expect(await orderCount()).toBe(5);
  });

  it('does not deadlock when orders list the same items in opposite order', async () => {
    await db.productVariant.update({ where: { id: first }, data: { stock: 100 } });

    const responses = await Promise.all(
      Array.from({ length: 40 }, (_, i) => {
        const items = [line(first), line(second)];
        return buy('ann', ...(i % 2 ? items.reverse() : items));
      }),
    );

    expect(countStatuses(responses)).toEqual({ 201: 40 });
    expect([await stock(first), await stock(second)]).toEqual([60, 60]);
  });

  it("hides one customer's orders from another", async () => {
    const { body } = await buy('ann', line(first));

    const read = await as('bob', 'get', `/${body.order.id}`);
    const list = await as('bob', 'get', '');
    const change = await as('bob', 'patch', `/${body.order.id}/status`, { status: 'CANCELLED' });

    expect(read.status).toBe(404);
    expect(list.body).toMatchObject({ items: [], total: 0 });
    expect(change.status).toBe(403);
    expect((await as('admin', 'get', `/${body.order.id}`)).status).toBe(200);
  });

  it('returns stock exactly once when a cancellation is sent many times', async () => {
    const { body } = await buy('ann', line(first, 4));

    const responses = await Promise.all(
      Array.from({ length: 15 }, () => setStatus(body.order.id, 'CANCELLED')),
    );

    expect(countStatuses(responses)).toEqual({ 200: 1, 409: 14 });
    expect(await stock(first)).toBe(5);
  });

  it('follows the allowed status changes and keeps stock for shipped orders', async () => {
    const { body } = await buy('ann', line(first, 2));
    const results = [];

    for (const status of ['DELIVERED', 'PROCESSING', 'SHIPPED', 'CANCELLED', 'DELIVERED']) {
      results.push((await setStatus(body.order.id, status)).status);
    }

    expect(results).toEqual([409, 200, 200, 409, 200]);
    expect(await stock(first)).toBe(3);
  });
});
