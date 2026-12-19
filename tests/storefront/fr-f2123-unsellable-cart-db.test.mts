// F-2123: a restricted_use line whose approved label is removed is flagged unsellable in the cart (the same rule checkout enforces), and is sellable again once the label returns.
// Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("cart line is unsellable when its restricted product loses the label", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const cart = await import("../../lib/cart/cart");
  const fx = await seedTenant("standard", [10], [100]);
  try {
    const p0 = fx.products[0];
    const label = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload/agrosphere/${fx.T}/label.png`;
    const setProduct = (data: Record<string, unknown>) => withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: p0.id }, data: data as never }));
    await setProduct({ regulatoryClass: "restricted_use", approvedLabelUrl: label });
    const owner = { customerId: fx.c1 };
    assert.ok((await cart.addToCart(fx.T, owner, p0.id, 1)).ok);
    let c = await cart.getCart(fx.T, owner);
    assert.equal(c.items[0].sellable, true);

    await setProduct({ approvedLabelUrl: null });
    c = await cart.getCart(fx.T, owner);
    assert.equal(c.items[0].sellable, false, "label removed: checkout would refuse this line");

    await setProduct({ approvedLabelUrl: label });
    c = await cart.getCart(fx.T, owner);
    assert.equal(c.items[0].sellable, true);
  } finally {
    await purgeTenant(fx.T);
  }
});
