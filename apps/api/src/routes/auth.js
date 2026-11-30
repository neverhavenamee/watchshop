import { Router } from 'express';
import { z } from 'zod';
import { emailSchema } from '../lib/email.js';
import { passwordSchema } from '../lib/password.js';
import { HttpError } from '../lib/errors.js';
import { createAuthenticate } from '../middleware/authenticate.js';
import { createRateLimit } from '../middleware/rate-limit.js';
import { validateBody } from '../middleware/validate.js';
import { checkCredentials, registerUser } from '../services/users.js';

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

// No password rules here beyond the bcrypt limit: bcrypt would silently ignore the
// extra bytes and accept a password that only starts correctly.
const loginSchema = z.strictObject({
  email: emailSchema,
  password: z
    .string()
    .min(1)
    .refine((value) => Buffer.byteLength(value) <= 72, 'must be at most 72 bytes'),
});

export function createAuthRouter({ db, tokens, rateLimit }) {
  const router = Router();
  const authenticate = createAuthenticate({ db, tokens });
  // Only failed logins count, to slow password guessing without blocking normal use.
  const loginLimit = createRateLimit({ limit: rateLimit, skipSuccessfulRequests: true });
  const registerLimit = createRateLimit({ limit: rateLimit });

  // Responses here describe an account, so they must not be cached.
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/register', registerLimit, validateBody(registerSchema), async (req, res) => {
    const user = await registerUser(db, req.validatedBody);
    res.status(201).json({ user });
  });

  router.post('/login', loginLimit, validateBody(loginSchema), async (req, res) => {
    const user = await checkCredentials(db, req.validatedBody);

    if (!user) {
      throw new HttpError(401, 'Invalid email or password');
    }

    res.json({
      token: tokens.sign(user.id),
      tokenType: 'Bearer',
      expiresIn: tokens.ttlSeconds,
      user,
    });
  });

  router.get('/me', authenticate, (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
