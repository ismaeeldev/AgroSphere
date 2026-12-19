// F-2167: the home product tiles skip sold-out products. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("home tiles show in-stock products, not the oldest sold-out ones", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { getHomeCatalog } = await import("../../lib/storefront/home-catalog");
  const fx = await seedTenant("standard", [10, 20, 30, 40, 50, 60], [0, 0, 0, 0, 100, 100]);
  try {
    const home = await getHomeCatalog(fx.T);
    assert.deepEqual(home.products.map((p) => p.id).sort(), [fx.products[4].id, fx.products[5].id].sort());
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { stock: 9 } }));
    const again = await getHomeCatalog(fx.T);
    assert.ok(again.products.some((p) => p.id === fx.products[0].id), "a restocked product returns to the tiles");
  } finally {
    await purgeTenant(fx.T);
  }
});
