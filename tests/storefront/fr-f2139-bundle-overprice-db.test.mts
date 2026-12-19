// F-2139: when a constituent's list price drops so the bundle costs more than its parts, the bundle is flagged needsAttention and leaves the storefront list.
// Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("a constituent price cut below the bundle price flags and hides the bundle", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const bundles = await import("../../lib/bundles/server");
  const fx = await seedTenant("standard", [10, 20], [100, 100]);
  try {
    const [p0, p1] = fx.products;
    const id = await bundles.createBundle(fx.T, { name: `Parts ${fx.T.slice(-6)}`, price: 25, isActive: true, items: [{ productId: p0.id, quantity: 1 }, { productId: p1.id, quantity: 1 }] } as never);
    assert.equal((await bundles.listStorefrontBundles(fx.T)).length, 1);

    // parts now 3 + 20 = 23 < bundle 25
    await withTenantContext(fx.T, async (tx) => {
      await tx.product.update({ where: { id: p0.id }, data: { price: 3 } });
      assert.equal(await bundles.flagOverpricedBundles(tx, fx.T, p0.id), 1);
    });
    const row = await withTenantContext(fx.T, (tx) => tx.bundle.findUniqueOrThrow({ where: { id }, select: { needsAttention: true } }));
    assert.equal(row.needsAttention, true);
    assert.equal((await bundles.listStorefrontBundles(fx.T)).length, 0, "flagged bundle hidden from the storefront");
  } finally {
    await purgeTenant(fx.T);
  }
});
