import { HttpError } from '../lib/errors.js';
import { byVariantId, orderFields } from './orders.js';

// The only allowed changes. DELIVERED and CANCELLED are final.
export const transitions = {
  PENDING: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

// A customer's queries are always limited to their own orders. Anything that is not
// an admin is treated as a customer.
const visibleTo = (user) => (user.role === 'ADMIN' ? {} : { userId: user.id });

export async function listOrders(db, user, { page, pageSize }) {
  const where = visibleTo(user);
  const [items, total] = await Promise.all([
    db.order.findMany({
      where,
      select: orderFields,
      orderBy: { id: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.order.count({ where }),
  ]);

  return { items, page, pageSize, total };
}

export async function getOrder(db, user, id) {
  const order = await db.order.findFirst({
    where: { id, ...visibleTo(user) },
    select: orderFields,
  });

  // Someone else's order gets the same answer as a missing one, so ids reveal nothing.
  if (!order) {
    throw new HttpError(404, 'Order not found');
  }

  return order;
}

export function changeOrderStatus(db, id, status) {
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id },
      select: { status: true, items: { select: { variantId: true, quantity: true } } },
    });

    if (!order) {
      throw new HttpError(404, 'Order not found');
    }
    if (!transitions[order.status].includes(status)) {
      throw new HttpError(409, `Cannot change status from ${order.status} to ${status}`);
    }

    // Matching on the old status lets only one of two simultaneous requests win, which
    // is what stops a cancellation from returning the stock twice.
    const { count } = await tx.order.updateMany({
      where: { id, status: order.status },
      data: { status },
    });
    if (count === 0) {
      throw new HttpError(409, 'Order was changed by another request');
    }

    if (status === 'CANCELLED') {
      for (const { variantId, quantity } of order.items.sort(byVariantId)) {
        await tx.productVariant.update({
          where: { id: variantId },
          data: { stock: { increment: quantity } },
        });
      }
    }

    return tx.order.findUniqueOrThrow({ where: { id }, select: orderFields });
  });
}
