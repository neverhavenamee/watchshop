import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedAdmin } from '../../prisma/seed-admin.js';
import { seedCatalog } from '../../prisma/seed-catalog.js';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/lib/db.js';
import { createLogger } from '../../src/lib/logger.js';
import { createTokenService } from '../../src/lib/tokens.js';

// These tests write data, so they use their own variable instead of DATABASE_URL
// to avoid touching a database by accident.
const databaseUrl = process.env.TEST_DATABASE_URL;

// Skipping is fine on a developer machine, but CI must never skip them silently.
if (process.env.CI && !databaseUrl) {
  throw new Error('TEST_DATABASE_URL must be set in CI');
}

describe.skipIf(!databaseUrl)('with a real database', () => {
  const email = `seed-test-${process.pid}@example.test`;
  const customerEmail = `auth-test-${process.pid}@example.test`;
  let db;

  beforeAll(() => {
    db = createDb(databaseUrl);
  });

  afterAll(async () => {
    await db?.user.deleteMany({ where: { email: { in: [email, customerEmail] } } });
    await db?.$disconnect();
  });

  it('reports ready', async () => {
    const app = createApp({ logger: createLogger({ level: 'silent' }), db });

    const response = await request(app).get('/api/health/ready');

    expect(response.status).toBe(200);
  });

  it('registers, logs in and reads the current user', async () => {
    const tokens = createTokenService({ secret: randomBytes(32).toString('hex'), ttlSeconds: 600 });
    const app = createApp({ logger: createLogger({ level: 'silent' }), db, tokens });
    const account = { email: customerEmail, password: 'a-long-test-password' };
    const register = () =>
      request(app)
        .post('/api/auth/register')
        .send({ ...account, firstName: 'Ann', lastName: 'Tester' });

    const created = await register();
    // The real unique index, not a simulated error.
    const duplicate = await register();
    const login = await request(app).post('/api/auth/login').send(account);
    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`);

    expect([created.status, duplicate.status, login.status, me.status]).toEqual([
      201, 409, 200, 200,
    ]);
    expect(me.body.user).toMatchObject({ email: customerEmail, role: 'CUSTOMER' });
    for (const response of [created, login, me]) {
      expect(response.body.user).not.toHaveProperty('passwordHash');
    }
  });

  it('seeds the catalog without creating duplicates', async () => {
    const count = async () => [await db.product.count(), await db.productVariant.count()];

    await seedCatalog(db);
    const first = await count();
    await seedCatalog(db);

    expect(await count()).toEqual(first);
  });

  it.each([
    ['stock', { stock: -1 }, 'product_variants_stock_check'],
    ['price', { price: '-1' }, 'product_variants_price_check'],
  ])('rejects a negative %s in the database', async (_field, data, constraint) => {
    await seedCatalog(db);
    const { id } = await db.productVariant.findFirstOrThrow({ select: { id: true } });

    await expect(db.productVariant.update({ where: { id }, data })).rejects.toThrow(constraint);
  });

  it('stores only a password hash and never overwrites an existing account', async () => {
    const password = 'first-test-password';

    await seedAdmin(db, { email, password });
    await db.user.update({ where: { email }, data: { role: 'CUSTOMER' } });
    const result = await seedAdmin(db, { email, password: 'second-test-password' });

    const user = await db.user.findUniqueOrThrow({ where: { email } });
    expect(result.role).toBe('CUSTOMER');
    expect(user.passwordHash).not.toContain(password);
    expect(await bcrypt.compare(password, user.passwordHash)).toBe(true);
  });
});
