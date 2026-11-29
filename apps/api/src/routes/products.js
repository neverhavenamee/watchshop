import { Router } from 'express';
import { parseId } from '../lib/ids.js';
import { validateQuery } from '../middleware/validate.js';
import { listProductsSchema } from '../schemas/products.js';
import { getProduct, listProducts } from '../services/products.js';

export function createProductsRouter({ db }) {
  const router = Router();

  router.get('/', validateQuery(listProductsSchema), async (req, res) => {
    res.json(await listProducts(db, req.validatedQuery));
  });

  router.get('/:productId', async (req, res) => {
    const product = await getProduct(db, parseId(req.params.productId));
    res.json({ product });
  });

  return router;
}
