// F-2146: the product page's kit links list only kits that can be bought now (every constituent in stock). Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("a kit with a sold-out constituent is not advertised on the product page", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const bundles = await import("../../lib/bundles/server");
  const fx = await seedTenant("standard", [10, 20, 30], [100, 100, 100]);
  try {
    const [p0, p1, p2] = fx.products;
    const soldOut = await bundles.createBundle(fx.T, { name: `Pair ${fx.T.slice(-6)}`, price: 25, isActive: true, items: [{ productId: p0.id, quantity: 1 }, { productId: p1.id, quantity: 1 }] } as never);
    const inStock = await bundles.createBundle(fx.T, { name: `Duo ${fx.T.slice(-6)}`, price: 40, isActive: true, items: [{ productId: p0.id, quantity: 1 }, { productId: p2.id, quantity: 1 }] } as never);
    assert.equal((await bundles.listAvailableKitsForProduct(fx.T, p0.id)).length, 2);

    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: p1.id }, data: { stock: 0 } }));
    const kits = await bundles.listAvailableKitsForProduct(fx.T, p0.id);
    assert.deepEqual(kits.map((k) => k.id), [inStock]);
    assert.ok(!kits.some((k) => k.id === soldOut));
  } finally {
    await purgeTenant(fx.T);
  }
});
