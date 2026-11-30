import { Router } from 'express';
import { parseId } from '../lib/ids.js';
import { createAuthenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/require-role.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import { createOrderSchema, listOrdersSchema, updateStatusSchema } from '../schemas/orders.js';
import { changeOrderStatus, getOrder, listOrders } from '../services/order-history.js';
import { createOrder } from '../services/orders.js';

export function createOrdersRouter({ db, tokens }) {
  const router = Router();

  // Orders are personal data: never cached, and every route requires a user.
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(createAuthenticate({ db, tokens }));

  router.post('/', validateBody(createOrderSchema), async (req, res) => {
    // The owner comes from the token, never from the request body.
    const order = await createOrder(db, req.user.id, req.validatedBody.items);
    req.log.info({ userId: req.user.id, orderId: order.id }, 'order created');
    res.status(201).json({ order });
  });

  router.get('/', validateQuery(listOrdersSchema), async (req, res) => {
    res.json(await listOrders(db, req.user, req.validatedQuery));
  });

  router.get('/:orderId', async (req, res) => {
    const order = await getOrder(db, req.user, parseId(req.params.orderId));
    res.json({ order });
  });

  router.patch(
    '/:orderId/status',
    requireRole('ADMIN'),
    validateBody(updateStatusSchema),
    async (req, res) => {
      const orderId = parseId(req.params.orderId);
      const order = await changeOrderStatus(db, orderId, req.validatedBody.status);
      req.log.info({ adminId: req.user.id, orderId, status: order.status }, 'order status changed');
      res.json({ order });
    },
  );

  return router;
}
