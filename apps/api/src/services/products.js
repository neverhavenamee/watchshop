import { HttpError } from '../lib/errors.js';

// Allowlists: a column added later is not published until it is listed here.
export const variantFields = {
  id: true,
  sku: true,
  caseSizeMm: true,
  strapMaterial: true,
  strapColor: true,
  price: true,
  stock: true,
};

export const productFields = {
  id: true,
  name: true,
  brand: true,
  description: true,
  imageUrl: true,
  movement: true,
  gender: true,
  waterResistanceM: true,
  variants: { select: variantFields, orderBy: { id: 'asc' } },
};

// Prisma builds ILIKE patterns from these filters without escaping the wildcards, so
// a search for "%" would otherwise match every product.
const escapeLike = (value) => value.replace(/[\\%_]/g, '\\$&');

export async function listProducts(db, { search, brand, movement, gender, page, pageSize }) {
  const contains = (value) => ({ contains: escapeLike(value), mode: 'insensitive' });
  const where = {
    movement,
    gender,
    brand: brand ? { equals: escapeLike(brand), mode: 'insensitive' } : undefined,
    OR: search ? [{ name: contains(search) }, { brand: contains(search) }] : undefined,
  };

  const [items, total] = await Promise.all([
    db.product.findMany({
      where,
      select: productFields,
      // A stable order, so pages do not overlap.
      orderBy: { id: 'asc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.product.count({ where }),
  ]);

  return { items, page, pageSize, total };
}

export async function getProduct(db, id) {
  const product = await db.product.findUnique({ where: { id }, select: productFields });

  if (!product) {
    throw new HttpError(404, 'Product not found');
  }

  return product;
}
