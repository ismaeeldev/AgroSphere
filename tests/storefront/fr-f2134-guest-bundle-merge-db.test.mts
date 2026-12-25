// F-2134: a guest can add a bundle, and the bundle line moves into the account cart on login. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("guest bundle add merges into the customer's cart on login", async () => {
  const bundles = await import("../../lib/bundles/server");
  const cart = await import("../../lib/cart/cart");
  const fx = await seedTenant("standard", [10, 20], [100, 100]);
  try {
    const [p0, p1] = fx.products;
    const bundleId = await bundles.createBundle(fx.T, { name: `Guest bundle ${fx.T.slice(-6)}`, price: 25, isActive: true, items: [{ productId: p0.id, quantity: 1 }, { productId: p1.id, quantity: 1 }] } as never);
    const guest = { anonymousId: `g-${fx.T.slice(-8)}` };
    const added = await bundles.addBundleToCart(fx.T, guest, bundleId, 1);
    assert.equal(added.ok, true, JSON.stringify(added));

    assert.equal((await cart.mergeCartOnLogin(fx.T, guest.anonymousId, fx.c2)).merged, true);
    const merged = await cart.getCart(fx.T, { customerId: fx.c2 });
    const views = await bundles.getCartBundleViews(fx.T, merged.id);
    assert.equal(views.length, 1);
    assert.equal(views[0].bundleId, bundleId);
    assert.equal(views[0].quantity, 1);
  } finally {
    await purgeTenant(fx.T);
  }
});
