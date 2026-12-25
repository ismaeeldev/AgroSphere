// F-2141: the storefront bundle list shows every active bundle a Business tenant can have (up to 200), not the first 50. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("listStorefrontBundles returns more than 50 bundles for a Business tenant", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const bundles = await import("../../lib/bundles/server");
  const fx = await seedTenant("business", [10], [100]);
  try {
    const N = 60;
    const rows = Array.from({ length: N }, (_, i) => ({ tenantId: fx.T, name: `Bundle ${i} ${fx.T.slice(-6)}`, bundlePrice: 10, isActive: true, items: [] }));
    await withTenantContext(fx.T, (tx) => tx.bundle.createMany({ data: rows as never }));
    const list = await bundles.listStorefrontBundles(fx.T);
    assert.equal(list.length, N, "all 60 active bundles are listed, the banner count matches");
  } finally {
    await purgeTenant(fx.T);
  }
});
