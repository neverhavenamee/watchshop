import { Router } from 'express';
import { z } from 'zod';
import { emailSchema } from '../lib/email.js';
import { passwordSchema } from '../lib/password.js';
import { validateBody } from '../middleware/validate.js';
import { registerUser } from '../services/users.js';

const text = (max) => z.string().trim().min(1).max(max);

// Strict: unknown fields such as "role" are rejected instead of silently ignored.
const registerSchema = z.strictObject({
  email: emailSchema,
  password: passwordSchema,
  firstName: text(100),
  lastName: text(100),
  phone: text(30).optional(),
  address: text(200).optional(),
  city: text(100).optional(),
  postalCode: text(20).optional(),
});

export function createAuthRouter({ db }) {
  const router = Router();

  // Responses here describe an account, so they must not be cached.
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/register', validateBody(registerSchema), async (req, res) => {
    const user = await registerUser(db, req.validatedBody);
    res.status(201).json({ user });
  });

  return router;
}
