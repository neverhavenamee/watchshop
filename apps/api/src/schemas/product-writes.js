import { z } from 'zod';
import { genders, movements } from './products.js';

const text = (max) => z.string().trim().min(1).max(max);

// Only https: a "javascript:" or "data:" URL could run code in the web app.
const imageUrl = z
  .url({ protocol: /^https$/ })
  .max(2048)
  .nullable();

// Decimals are sent as strings so they never pass through floating point numbers.
// The digit limits match the database columns.
const price = z
  .string()
  .regex(/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/, 'must be a decimal such as "8900000"');
const caseSizeMm = z.string().regex(/^[1-9]\d?(\.\d)?$/, 'must be a size such as "40.5"');

const productShape = {
  name: text(100),
  brand: text(100),
  description: text(2000),
  imageUrl: imageUrl.optional(),
  movement: z.enum(movements),
  gender: z.enum(genders),
  waterResistanceM: z.int().min(0).max(20_000),
};

const variantShape = {
  sku: z.string().regex(/^[A-Z0-9][A-Z0-9-]{2,39}$/, 'must use A-Z, 0-9 and "-"'),
  caseSizeMm,
  strapMaterial: text(50),
  strapColor: text(50),
  price,
  stock: z.int().min(0).max(1_000_000),
};

// An update may change any subset of the fields, but not nothing.
const partialUpdate = (shape) =>
  z
    .strictObject(shape)
    .partial()
    .refine((data) => Object.keys(data).length > 0, 'at least one field is required');

export const createProductSchema = z.strictObject(productShape);
export const updateProductSchema = partialUpdate(productShape);
export const createVariantSchema = z.strictObject(variantShape);
export const updateVariantSchema = partialUpdate(variantShape);
