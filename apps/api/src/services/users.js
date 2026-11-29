import { randomUUID } from 'node:crypto';
import { HttpError } from '../lib/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';

// Compared against when the email is unknown, so that case takes as long as a wrong
// password and response time does not reveal which emails are registered.
const dummyHash = hashPassword(randomUUID());

// An allowlist, so a new column (or passwordHash) is never returned by accident.
export const publicUserFields = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  address: true,
  city: true,
  postalCode: true,
  role: true,
};

export async function registerUser(db, { password, ...profile }) {
  const passwordHash = await hashPassword(password);

  try {
    return await db.user.create({
      // The role is set here and never taken from the request.
      data: { ...profile, passwordHash, role: 'CUSTOMER' },
      select: publicUserFields,
    });
  } catch (error) {
    // Relying on the unique index also covers two registrations at the same moment.
    if (error.code === 'P2002') {
      throw new HttpError(409, 'Email is already registered');
    }
    throw error;
  }
}

// Returns the user without the hash, or null. The caller cannot tell which part
// of the credentials was wrong.
export async function checkCredentials(db, { email, password }) {
  const user = await db.user.findUnique({
    where: { email },
    select: { ...publicUserFields, passwordHash: true },
  });
  const { passwordHash, ...publicUser } = user ?? {};
  const matches = await verifyPassword(password, passwordHash ?? (await dummyHash));

  if (!user || !matches) {
    return null;
  }

  return publicUser;
}
