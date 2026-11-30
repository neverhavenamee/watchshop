import { z } from 'zod';

export const movements = ['AUTOMATIC', 'MANUAL', 'QUARTZ', 'SOLAR'];
export const genders = ['MEN', 'WOMEN', 'UNISEX'];

// Strict, and every value is bounded: a repeated parameter arrives as an array and
// is rejected, and a client cannot ask for the whole table at once.
export const listProductsSchema = z.strictObject({
  search: z.string().trim().min(1).max(100).optional(),
  brand: z.string().trim().min(1).max(100).optional(),
  movement: z.enum(movements).optional(),
  gender: z.enum(genders).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});
