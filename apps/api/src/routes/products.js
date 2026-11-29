import { Router } from 'express';
import { parseId } from '../lib/ids.js';
import { createAuthenticate } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/require-role.js';
import { validateBody, validateQuery } from '../middleware/validate.js';
import {
  createProductSchema,
  createVariantSchema,
  updateProductSchema,
  updateVariantSchema,
} from '../schemas/product-writes.js';
import { listProductsSchema } from '../schemas/products.js';
import {
  createProduct,
  createVariant,
  deleteProduct,
  deleteVariant,
  updateProduct,
  updateVariant,
} from '../services/product-admin.js';
import { getProduct, listProducts } from '../services/products.js';

export function createProductsRouter({ db, tokens }) {
  const router = Router();
  // Runs before validation, so strangers learn nothing about what a route accepts.
  const adminOnly = [createAuthenticate({ db, tokens }), requireRole('ADMIN')];

  // A record of who changed the catalog.
  const audit = (req, action, target) => {
    req.log.info({ adminId: req.user.id, ...target }, `catalog ${action}`);
  };

  router.get('/', validateQuery(listProductsSchema), async (req, res) => {
    res.json(await listProducts(db, req.validatedQuery));
  });

  router.get('/:productId', async (req, res) => {
    const product = await getProduct(db, parseId(req.params.productId));
    res.json({ product });
  });

  router.post('/', adminOnly, validateBody(createProductSchema), async (req, res) => {
    const product = await createProduct(db, req.validatedBody);
    audit(req, 'product created', { productId: product.id });
    res.status(201).json({ product });
  });

  router.patch('/:productId', adminOnly, validateBody(updateProductSchema), async (req, res) => {
    const productId = parseId(req.params.productId);
    const product = await updateProduct(db, productId, req.validatedBody);
    audit(req, 'product updated', { productId });
    res.json({ product });
  });

  router.delete('/:productId', adminOnly, async (req, res) => {
    const productId = parseId(req.params.productId);
    await deleteProduct(db, productId);
    audit(req, 'product deleted', { productId });
    res.status(204).end();
  });

  router.post(
    '/:productId/variants',
    adminOnly,
    validateBody(createVariantSchema),
    async (req, res) => {
      const productId = parseId(req.params.productId);
      const variant = await createVariant(db, productId, req.validatedBody);
      audit(req, 'variant created', { productId, variantId: variant.id });
      res.status(201).json({ variant });
    },
  );

  router.patch(
    '/:productId/variants/:variantId',
    adminOnly,
    validateBody(updateVariantSchema),
    async (req, res) => {
      const productId = parseId(req.params.productId);
      const variantId = parseId(req.params.variantId);
      const variant = await updateVariant(db, productId, variantId, req.validatedBody);
      audit(req, 'variant updated', { productId, variantId });
      res.json({ variant });
    },
  );

  router.delete('/:productId/variants/:variantId', adminOnly, async (req, res) => {
    const productId = parseId(req.params.productId);
    const variantId = parseId(req.params.variantId);
    await deleteVariant(db, productId, variantId);
    audit(req, 'variant deleted', { productId, variantId });
    res.status(204).end();
  });

  return router;
}
