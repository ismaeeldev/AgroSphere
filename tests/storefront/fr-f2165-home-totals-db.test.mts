// F-2165: the home page totals count the whole store, not the six categories shown. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("home totals count all 9 categories and all visible products while the grid shows six", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { getHomeCatalog } = await import("../../lib/storefront/home-catalog");
  const fx = await seedTenant("standard", [10], [100]);
  try {
    await withTenantContext(fx.T, async (tx) => {
      for (let i = 0; i < 8; i++) {
        const c = await tx.category.create({ data: { tenantId: fx.T, name: `Cat ${String.fromCharCode(65 + i)} ${fx.T.slice(-6)}`, icon: "Leaf" } as never });
        await tx.product.create({ data: { tenantId: fx.T, name: `Item ${i} ${fx.T.slice(-6)}`, description: "word ".repeat(25), categoryId: c.id, price: 10, currency: "USD", images: [], stock: 5, regulatoryClass: "general_use", isActive: true } as never });
      }
    });
    const home = await getHomeCatalog(fx.T);
    assert.equal(home.categories.length, 6, "the grid still shows six");
    assert.equal(home.totals.categories, 9, "9 categories with products: the seeded one plus the eight added");
    assert.equal(home.totals.products, 9, "9 visible products across the store");
  } finally {
    await purgeTenant(fx.T);
  }
});
