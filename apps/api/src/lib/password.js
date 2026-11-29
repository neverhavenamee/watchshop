import bcrypt from 'bcrypt';
import { z } from 'zod';

const BCRYPT_ROUNDS = 12;

export const passwordSchema = z
  .string()
  .min(12)
  // bcrypt ignores everything after 72 bytes, so longer passwords are rejected.
  .refine((value) => Buffer.byteLength(value) <= 72, 'must be at most 72 bytes');

export const hashPassword = (password) => bcrypt.hash(password, BCRYPT_ROUNDS);

export const verifyPassword = (password, hash) => bcrypt.compare(password, hash);
