import { createDb } from '../src/lib/db.js';
import { readAdminInput, seedAdmin } from './seed-admin.js';
import { seedCatalog } from './seed-catalog.js';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required');
}

// Validate before connecting so a bad value does not leave a half-finished seed.
const adminInput = readAdminInput(process.env);
const db = createDb(process.env.DATABASE_URL);

try {
  await seedCatalog(db);
  console.log(`Catalog ready: ${await db.product.count()} products`);

  if (adminInput) {
    const user = await seedAdmin(db, adminInput);
    if (user.role === 'ADMIN') {
      console.log('Admin account ready');
    } else {
      console.warn('SEED_ADMIN_EMAIL belongs to a customer account; it was left unchanged');
    }
  } else {
    console.log('No admin requested (SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are not set)');
  }
} finally {
  await db.$disconnect();
}
