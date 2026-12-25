// F-2103 / F-2105 / F-2106: the cart "price changed" notice compares the EFFECTIVE (volume-tier) unit price, and a guest-cart merge keeps the guest's addedPrice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextAddedPrice, priceChanged } from "../../lib/cart/cart";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("nextAddedPrice (pure)", () => {
  assert.equal(nextAddedPrice(null, null, 8.5), 8.5);
  assert.equal(nextAddedPrice(8.5, 8.5, 8.5), 8.5);
  assert.equal(nextAddedPrice(10, 12, 12), 10, "a pending change is kept, not hidden");
  assert.equal(priceChanged(8.5, 9.5), true);
});

test("tier-aware notice and merge keep addedPrice", async () => {

  const { withTenantContext } = await import("../../lib/auth-db");
  const cart = await import("../../lib/cart/cart");
  const fx = await seedTenant("standard", [10, 40], [500, 500]);
  try {
    const [p0, p1] = fx.products;
    const upd = (id: string, data: Record<string, unknown>) => withTenantContext(fx.T, (tx) => tx.product.update({ where: { id }, data }));
    await upd(p0.id, { priceBreaks: [{ minQty: 10, price: 8.5 }] });
    const owner = { customerId: fx.c1 };
    const r = await cart.addToCart(fx.T, owner, p0.id, 10);
    assert.ok(r.ok);
    let c = await cart.getCart(fx.T, owner);
    assert.equal(c.items[0].addedPrice, 8.5, "stores the effective tier price, not the list price");
    assert.equal(c.items[0].priceChanged, false);
    // list price rises, tier unchanged: the customer still pays 8.50, so no notice
    await upd(p0.id, { price: 12 });
    c = await cart.getCart(fx.T, owner);
    assert.equal(c.items[0].priceChanged, false, "list change that does not touch the effective price raises no notice");
    // tier rises: real increase -> notice 8.50 -> 9.50
    await upd(p0.id, { priceBreaks: [{ minQty: 10, price: 9.5 }] });
    c = await cart.getCart(fx.T, owner);
    assert.equal(c.items[0].priceChanged, true);
    const n = cart.cartPriceNotices(c.items);
    assert.ok(n[0].from.includes("8.50") && n[0].to.includes("9.50"), JSON.stringify(n));
    // F-2105: guest line added at 40, price rises to 55, login merge keeps the 40 baseline
    const guest = { anonymousId: `g-${fx.T.slice(-8)}` };
    assert.ok((await cart.addToCart(fx.T, guest, p1.id, 1)).ok);
    await upd(p1.id, { price: 55 });
    assert.equal((await cart.mergeCartOnLogin(fx.T, guest.anonymousId, fx.c2)).merged, true);
    const merged = await cart.getCart(fx.T, { customerId: fx.c2 });
    assert.equal(merged.items[0].addedPrice, 40);
    assert.equal(merged.items[0].priceChanged, true, "merged line shows 40 -> 55");
  } finally {
    await purgeTenant(fx.T);
  }
});
