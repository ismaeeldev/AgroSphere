// F-2180: instant-search suggestions come from one lean query: at most five visible matches by name, SKU or category. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("suggestProductsLean returns up to five visible matches and none for a miss", async () => {
  const { suggestProductsLean } = await import("../../lib/storefront/catalog");
  const fx = await seedTenant("standard", [10, 20, 30, 40, 50, 60, 70], [100, 100, 100, 100, 100, 100, 100]);
  try {
    const { withTenantContext } = await import("../../lib/auth-db");
    const first = await withTenantContext(fx.T, (tx) => tx.product.findUniqueOrThrow({ where: { id: fx.products[0].id }, select: { name: true } }));
    const term = first.name.slice(0, 12);
    const hits = await suggestProductsLean(fx.T, term);
    assert.ok(hits.length >= 1 && hits.length <= 5, String(hits.length));
    assert.ok(hits.some((h) => h.id === fx.products[0].id), "the matching product is suggested");
    assert.equal((await suggestProductsLean(fx.T, "zz-no-such-product-zz")).length, 0);
  } finally {
    await purgeTenant(fx.T);
  }
});
