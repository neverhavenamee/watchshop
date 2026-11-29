import { HttpError } from '../lib/errors.js';
import { hashPassword } from '../lib/password.js';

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
