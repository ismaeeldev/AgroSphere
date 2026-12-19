// F-2186: an empty (or bundle-only) cart reports the store's currency, not USD. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("cart currency falls back to the tenant default when there are no product lines", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { getCart } = await import("../../lib/cart/cart");
  const fx = await seedTenant("standard", [10], [100]);
  try {
    await withTenantContext(fx.T, (tx) => tx.tenant.update({ where: { id: fx.T }, data: { defaultCurrency: "PKR" } }));
    const cart = await getCart(fx.T, { customerId: fx.c1 });
    assert.equal(cart.items.length, 0);
    assert.equal(cart.currency, "PKR");
  } finally {
    await purgeTenant(fx.T);
  }
});
