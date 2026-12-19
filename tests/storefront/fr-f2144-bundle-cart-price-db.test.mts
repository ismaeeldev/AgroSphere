// F-2144: a bundle line remembers the price it was added at, and the cart flags it when the bundle price changes afterwards. Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("bundle cart line flags a later bundle price change", async () => {
  const bundles = await import("../../lib/bundles/server");
  const cart = await import("../../lib/cart/cart");
  const fx = await seedTenant("standard", [10, 20], [100, 100]);
  try {
    const [p0, p1] = fx.products;
    const items = [{ productId: p0.id, quantity: 1 }, { productId: p1.id, quantity: 1 }];
    const bundleId = await bundles.createBundle(fx.T, { name: `Kit ${fx.T.slice(-6)}`, price: 25, isActive: true, items } as never);
    const owner = { customerId: fx.c1 };
    assert.equal((await bundles.addBundleToCart(fx.T, owner, bundleId, 1)).ok, true);
    const c = await cart.getCart(fx.T, owner);
    let views = await bundles.getCartBundleViews(fx.T, c.id);
    assert.equal(views[0].addedPrice, 25);
    assert.equal(views[0].priceChanged, false);

    await bundles.updateBundle(fx.T, bundleId, { name: `Kit ${fx.T.slice(-6)}`, price: 30, isActive: true, items } as never);
    views = await bundles.getCartBundleViews(fx.T, c.id);
    assert.equal(views[0].unitPrice, 30);
    assert.equal(views[0].addedPrice, 25, "baseline kept");
    assert.equal(views[0].priceChanged, true, "the cart notices the change");

    // a further quantity change keeps the original baseline
    assert.equal((await bundles.addBundleToCart(fx.T, owner, bundleId, 1)).ok, true);
    views = await bundles.getCartBundleViews(fx.T, c.id);
    assert.equal(views[0].addedPrice, 25);
    assert.equal(views[0].priceChanged, true);
  } finally {
    await purgeTenant(fx.T);
  }
});
