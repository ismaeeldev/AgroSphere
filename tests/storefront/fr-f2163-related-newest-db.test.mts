// F-2163: related products come from the newest of the category, not only the oldest 12. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("a product created last in a 40-product category can appear as related", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { getRelatedProducts } = await import("../../lib/storefront/catalog");
  const fx = await seedTenant("standard", [10], [100]);
  try {
    const p0 = fx.products[0];
    const rows = Array.from({ length: 40 }, (_, i) => ({
      tenantId: fx.T, name: `Extra ${i} ${fx.T.slice(-6)}`, description: "word ".repeat(25), categoryId: fx.cat, price: 10, currency: "USD", images: [], stock: 5, regulatoryClass: "general_use", isActive: true,
    }));
    await withTenantContext(fx.T, (tx) => tx.product.createMany({ data: rows as never }));
    const newest = await withTenantContext(fx.T, (tx) => tx.product.findFirstOrThrow({ where: { tenantId: fx.T, name: { startsWith: "Extra 39 " } }, select: { id: true } }));
    const related = await getRelatedProducts(fx.T, { id: p0.id, categoryId: fx.cat } as never);
    assert.ok(related.some((r) => r.id === newest.id), "the newest product is among the related");
    assert.ok(!related.some((r) => r.id === p0.id), "the product itself is not related to itself");
  } finally {
    await purgeTenant(fx.T);
  }
});
