// F-2177: a CSV row without a SKU that repeats an existing product name in the same category is refused as a duplicate. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("findSameNameInCategory ignores case and spacing, the category and archived products", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { findSameNameInCategory } = await import("../../lib/product-import/engine");
  const fx = await seedTenant("standard", [10], [100]);
  try {
    await withTenantContext(fx.T, async (tx) => {
      await tx.product.update({ where: { id: fx.products[0].id }, data: { name: "Maize Seed Hybrid" } });
      const other = await tx.category.create({ data: { tenantId: fx.T, name: `Other ${fx.T.slice(-6)}`, icon: "Leaf" } as never });
      await tx.product.create({ data: { tenantId: fx.T, name: "Archived Twin", description: "word ".repeat(25), categoryId: fx.cat, price: 10, currency: "USD", images: [], stock: 1, regulatoryClass: "general_use", isActive: true, archivedAt: new Date() } as never });
      void other;
    });
    assert.equal(await findSameNameInCategory(fx.T, "  maize SEED hybrid ", fx.cat), true, "same name, different case and spacing");
    assert.equal(await findSameNameInCategory(fx.T, "Maize Seed Hybrid", "not-a-category"), false, "another category is not a duplicate");
    assert.equal(await findSameNameInCategory(fx.T, "Archived Twin", fx.cat), false, "an archived product does not block");
    assert.equal(await findSameNameInCategory(fx.T, "Brand New Product", fx.cat), false);
  } finally {
    await purgeTenant(fx.T);
  }
});
