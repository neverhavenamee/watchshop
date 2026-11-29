import { z } from 'zod';

const orderLine = z.strictObject({
  variantId: z.int().min(1).max(2_147_483_647),
  quantity: z.int().min(1).max(10),
});

// Strict, so a client cannot send a price, a total or another user's id.
export const createOrderSchema = z.strictObject({
  items: z
    .array(orderLine)
    .min(1)
    .max(20)
    .refine(
      (items) => new Set(items.map((item) => item.variantId)).size === items.length,
      'each variant may appear only once',
    ),
});

export const listOrdersSchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const updateStatusSchema = z.strictObject({
  status: z.enum(['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED']),
});
