import { z } from 'zod';
import { emailSchema } from '../src/lib/email.js';
import { hashPassword, passwordSchema } from '../src/lib/password.js';

const schema = z.object({ email: emailSchema, password: passwordSchema });

// Returns null when no admin was requested. There is deliberately no default account.
export function readAdminInput(env) {
  const email = env.SEED_ADMIN_EMAIL;
  const password = env.SEED_ADMIN_PASSWORD;

  if (!email && !password) {
    return null;
  }

  const result = schema.safeParse({ email, password });
  if (!result.success) {
    throw new Error(
      `Invalid SEED_ADMIN_EMAIL or SEED_ADMIN_PASSWORD:\n${z.prettifyError(result.error)}`,
    );
  }

  return result.data;
}

export async function seedAdmin(db, { email, password }) {
  const passwordHash = await hashPassword(password);

  // An existing account is left untouched: seeding must not reset a password or
  // silently promote a customer.
  return db.user.upsert({
    where: { email },
    update: {},
    create: { email, passwordHash, firstName: 'Shop', lastName: 'Admin', role: 'ADMIN' },
    select: { email: true, role: true },
  });
}
