import { products } from './seed-data.js';

// Safe to run repeatedly. Existing rows are not updated, so stock is never reset.
export async function seedCatalog(db) {
  for (const { variants, ...product } of products) {
    const { id: productId } = await db.product.upsert({
      where: { brand_name: { brand: product.brand, name: product.name } },
      update: {},
      create: product,
      select: { id: true },
    });

    for (const variant of variants) {
      await db.productVariant.upsert({
        where: { sku: variant.sku },
        update: {},
        create: { ...variant, productId },
      });
    }
  }
}
