import { Router } from 'express';
import { createAuthenticate } from '../middleware/authenticate.js';
import { validateBody } from '../middleware/validate.js';
import { createOrderSchema } from '../schemas/orders.js';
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

  return router;
}
