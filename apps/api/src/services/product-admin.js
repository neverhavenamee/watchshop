import { HttpError } from '../lib/errors.js';
import { productFields, variantFields } from './products.js';

// Turns expected database errors into client errors. Anything not listed in
// "responses" is rethrown and becomes a 500.
async function translateErrors(operation, responses) {
  try {
    return await operation;
  } catch (error) {
    const response = responses[error.code];
    if (response) {
      throw new HttpError(...response);
    }
    throw error;
  }
}

// P2002: unique constraint, P2025: record not found, P2003: foreign key constraint.
const productExists = [409, 'A product with this brand and name already exists'];
const skuExists = [409, 'SKU is already used'];
const productNotFound = [404, 'Product not found'];
const variantNotFound = [404, 'Variant not found'];

export const createProduct = (db, data) =>
  translateErrors(db.product.create({ data, select: productFields }), { P2002: productExists });

export const updateProduct = (db, id, data) =>
  translateErrors(db.product.update({ where: { id }, data, select: productFields }), {
    P2002: productExists,
    P2025: productNotFound,
  });

export const deleteProduct = (db, id) =>
  translateErrors(db.product.delete({ where: { id }, select: { id: true } }), {
    P2025: productNotFound,
    P2003: [409, 'Product has orders and cannot be deleted'],
  });

export const createVariant = (db, productId, data) =>
  translateErrors(
    db.productVariant.create({ data: { ...data, productId }, select: variantFields }),
    { P2002: skuExists, P2003: productNotFound },
  );

// Filtering on productId too means a variant is only reachable under its own product.
export const updateVariant = (db, productId, id, data) =>
  translateErrors(
    db.productVariant.update({ where: { id, productId }, data, select: variantFields }),
    { P2002: skuExists, P2025: variantNotFound },
  );

export const deleteVariant = (db, productId, id) =>
  translateErrors(db.productVariant.delete({ where: { id, productId }, select: { id: true } }), {
    P2025: variantNotFound,
    P2003: [409, 'Variant has orders and cannot be deleted'],
  });
