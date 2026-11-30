import bcrypt from 'bcrypt';
import { z } from 'zod';

const BCRYPT_ROUNDS = 12;

const schema = z.object({
  email: z.email(),
  // bcrypt ignores everything after 72 bytes, so longer passwords are rejected.
  password: z
    .string()
    .min(12)
    .refine((value) => Buffer.byteLength(value) <= 72, 'must be at most 72 bytes'),
});

// Returns null when no admin was requested. There is deliberately no default account.
export function readAdminInput(env) {
  const email = env.SEED_ADMIN_EMAIL;
  const password = env.SEED_ADMIN_PASSWORD;

  if (!email && !password) {
    return null;
  }

  const result = schema.safeParse({ email: email?.toLowerCase(), password });
  if (!result.success) {
    throw new Error(
      `Invalid SEED_ADMIN_EMAIL or SEED_ADMIN_PASSWORD:\n${z.prettifyError(result.error)}`,
    );
  }

  return result.data;
}

export async function seedAdmin(db, { email, password }) {
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  // An existing account is left untouched: seeding must not reset a password or
  // silently promote a customer.
  return db.user.upsert({
    where: { email },
    update: {},
    create: { email, passwordHash, firstName: 'Shop', lastName: 'Admin', role: 'ADMIN' },
    select: { email: true, role: true },
  });
}
