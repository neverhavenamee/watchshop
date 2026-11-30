import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/lib/db.js';
import { createLogger } from '../../src/lib/logger.js';
import { createTokenService } from '../../src/lib/tokens.js';

// database.test.js fails the run if CI has no database, so skipping here is safe.
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('catalog with a real database', () => {
  const brand = `Itest-${process.pid}`;
  const email = `catalog-test-${process.pid}@example.test`;
  const tokens = createTokenService({ secret: randomBytes(32).toString('hex'), ttlSeconds: 600 });
  const product = {
    name: 'Alpha',
    brand,
    description: 'Used by the catalog tests.',
    movement: 'QUARTZ',
    gender: 'UNISEX',
    waterResistanceM: 50,
  };
  const variant = {
    sku: `ITEST-${process.pid}`,
    caseSizeMm: '40.5',
    strapMaterial: 'steel',
    strapColor: 'black',
    price: '1500000.50',
    stock: 2,
  };
  let db;
  let app;
  let adminId;

  const asAdmin = (method, path, body) =>
    request(app)
      [method](`/api/products${path}`)
      .set('Authorization', `Bearer ${tokens.sign(adminId)}`)
      .send(body);

  beforeAll(async () => {
    db = createDb(databaseUrl);
    app = createApp({ logger: createLogger({ level: 'silent' }), db, tokens });
    const admin = await db.user.create({
      data: { email, passwordHash: 'unused', firstName: 'T', lastName: 'A', role: 'ADMIN' },
    });
    adminId = admin.id;
  });

  // Cleans up even when a test fails. Orders go first because they restrict deletes.
  afterAll(async () => {
    await db?.order.deleteMany({ where: { userId: adminId } });
    await db?.product.deleteMany({ where: { brand } });
    await db?.user.deleteMany({ where: { email } });
    await db?.$disconnect();
  });

  it('creates, finds, updates and deletes a product with a variant', async () => {
    const created = await asAdmin('post', '', product);
    const { id } = created.body.product;
    const added = await asAdmin('post', `/${id}/variants`, variant);
    const found = await request(app).get(`/api/products?brand=${brand.toUpperCase()}`);
    const updated = await asAdmin('patch', `/${id}/variants/${added.body.variant.id}`, {
      stock: 7,
    });

    expect([created.status, added.status, found.status, updated.status]).toEqual([
      201, 201, 200, 200,
    ]);
    expect(found.body.total).toBe(1);
    // Decimals come back as strings, so no precision is lost.
    expect(found.body.items[0].variants[0].price).toBe('1500000.5');
    expect(updated.body.variant.stock).toBe(7);

    expect((await asAdmin('delete', `/${id}`)).status).toBe(204);
    expect((await request(app).get(`/api/products/${id}`)).status).toBe(404);
    expect(await db.productVariant.count({ where: { sku: variant.sku } })).toBe(0);
  });

  it('reports conflicts and missing records', async () => {
    const { body } = await asAdmin('post', '', { ...product, name: 'Beta' });
    const { id } = body.product;
    const other = await asAdmin('post', '', { ...product, name: 'Gamma' });
    const { body: added } = await asAdmin('post', `/${id}/variants`, variant);
    const variantId = added.variant.id;

    const statuses = {
      duplicateProduct: await asAdmin('post', '', { ...product, name: 'Beta' }),
      duplicateSku: await asAdmin('post', `/${id}/variants`, variant),
      missingProduct: await asAdmin('patch', '/2147483647', { name: 'x' }),
      variantOfMissingProduct: await asAdmin('post', '/2147483647/variants', {
        ...variant,
        sku: `${variant.sku}-B`,
      }),
      // A variant must not be reachable through a different product.
      otherProductUpdate: await asAdmin(
        'patch',
        `/${other.body.product.id}/variants/${variantId}`,
        { stock: 0 },
      ),
      otherProductDelete: await asAdmin(
        'delete',
        `/${other.body.product.id}/variants/${variantId}`,
      ),
    };

    expect(Object.fromEntries(Object.entries(statuses).map(([k, r]) => [k, r.status]))).toEqual({
      duplicateProduct: 409,
      duplicateSku: 409,
      missingProduct: 404,
      variantOfMissingProduct: 404,
      otherProductUpdate: 404,
      otherProductDelete: 404,
    });

    // Once ordered, neither the variant nor its product may disappear.
    const order = await db.order.create({
      data: {
        userId: adminId,
        totalPrice: '1',
        items: { create: { variantId, quantity: 1, unitPrice: '1' } },
      },
    });

    expect((await asAdmin('delete', `/${id}/variants/${variantId}`)).status).toBe(409);
    expect((await asAdmin('delete', `/${id}`)).status).toBe(409);
    await db.order.delete({ where: { id: order.id } });
  });

  it.each(['%', '_', '\\'])('treats %s in a search as ordinary text', async (character) => {
    await asAdmin('post', '', { ...product, name: `Search ${character.codePointAt(0)}` });

    const response = await request(app).get(
      `/api/products?search=${encodeURIComponent(character)}`,
    );
    const byBrand = await request(app).get(
      `/api/products?brand=${encodeURIComponent(brand.slice(0, -1) + character)}`,
    );

    expect(response.body.total).toBe(0);
    expect(byBrand.body.total).toBe(0);
  });
});
