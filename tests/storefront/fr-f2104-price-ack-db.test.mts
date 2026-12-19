// F-2104: dismissing the cart "price changed" notice rebases the line's baseline, so it does not come back until the price moves again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("acknowledgePriceChange clears the notice and a later change shows again", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const cart = await import("../../lib/cart/cart");
  const fx = await seedTenant("standard", [10], [500]);
  try {
    const p0 = fx.products[0];
    const upd = (data: Record<string, unknown>) => withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: p0.id }, data }));
    const owner = { customerId: fx.c1 };
    assert.ok((await cart.addToCart(fx.T, owner, p0.id, 2)).ok);
    await upd({ price: 12 });
    let c = await cart.getCart(fx.T, owner);
    assert.equal(c.items[0].priceChanged, true);
    assert.equal(cart.cartPriceNotices(c.items).length, 1);

    assert.deepEqual(await cart.acknowledgePriceChange(fx.T, owner, p0.id), { acknowledged: true });
    c = await cart.getCart(fx.T, owner);
    assert.equal(c.items[0].addedPrice, 12, "baseline rebased to the accepted price");
    assert.equal(c.items[0].priceChanged, false);
    assert.equal(cart.cartPriceNotices(c.items).length, 0, "notice gone after dismiss");

    // a further real change raises the notice again
    await upd({ price: 14 });
    c = await cart.getCart(fx.T, owner);
    assert.equal(cart.cartPriceNotices(c.items).length, 1);

    // an unknown line or a guest without a cart is a no-op
    assert.deepEqual(await cart.acknowledgePriceChange(fx.T, owner, "not-in-cart"), { acknowledged: false });
    assert.deepEqual(await cart.acknowledgePriceChange(fx.T, { anonymousId: `none-${fx.T.slice(-8)}` }, p0.id), { acknowledged: false });
  } finally {
    await purgeTenant(fx.T);
  }
});
