import { Prisma } from '@prisma/client';
import { HttpError } from '../lib/errors.js';

// The largest value of the totalPrice column.
const MAX_TOTAL = new Prisma.Decimal('999999999999.99');

export const orderFields = {
  id: true,
  userId: true,
  status: true,
  totalPrice: true,
  createdAt: true,
  updatedAt: true,
  items: {
    select: {
      variantId: true,
      quantity: true,
      unitPrice: true,
      variant: {
        select: { sku: true, product: { select: { id: true, name: true, brand: true } } },
      },
    },
    orderBy: { id: 'asc' },
  },
};

// Every transaction locks variants in this order. Without a common order, two orders
// for the same items could each wait for the other (a deadlock).
export const byVariantId = (a, b) => a.variantId - b.variantId;

export function createOrder(db, userId, items) {
  // One transaction: if any line fails, no stock is taken and no order is saved.
  return db.$transaction(async (tx) => {
    const lines = [];

    for (const { variantId, quantity } of [...items].sort(byVariantId)) {
      // The check and the decrement are a single statement. Reading the stock first
      // would let two buyers both see the last item and both take it.
      const { count } = await tx.productVariant.updateMany({
        where: { id: variantId, stock: { gte: quantity } },
        data: { stock: { decrement: quantity } },
      });

      if (count === 0) {
        throw await stockError(tx, variantId);
      }

      // The update locked the row, so the price cannot change before we commit.
      const { price } = await tx.productVariant.findUniqueOrThrow({
        where: { id: variantId },
        select: { price: true },
      });
      lines.push({ variantId, quantity, unitPrice: price });
    }

    // Decimal arithmetic: floating point numbers would introduce rounding errors.
    const totalPrice = lines.reduce(
      (total, line) => total.plus(line.unitPrice.times(line.quantity)),
      new Prisma.Decimal(0),
    );

    if (totalPrice.greaterThan(MAX_TOTAL)) {
      throw new HttpError(422, 'Order total is too large');
    }

    return tx.order.create({
      data: { userId, totalPrice, items: { create: lines } },
      select: orderFields,
    });
  });
}

async function stockError(tx, variantId) {
  const exists = await tx.productVariant.findUnique({
    where: { id: variantId },
    select: { id: true },
  });
  const [status, message] = exists ? [409, 'Insufficient stock'] : [404, 'Variant not found'];

  return new HttpError(status, message, [{ variantId, message }]);
}
