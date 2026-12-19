// F-2130 / F-2128 / F-2147 (real Neon, THROWAWAY tenant, purged): reorder twice keeps the order quantity; the cart caps distinct lines; tiers above a cart line are refused.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { reorderFromOrder } = await import("../../lib/orders/reorder");
const cart = await import("../../lib/cart/cart");
const { validatePriceBreaks } = await import("../../lib/pricing/volume-pricing");
const fx = await H.seedTenant("standard", [10, 20], [500, 500]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-2130 reorder is idempotent", () => {
  it("reordering the same order twice leaves the cart at the order quantity", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 10]], { status: "delivered" });
    await reorderFromOrder(o.id, fx.c1, { tenantId: fx.T });
    await reorderFromOrder(o.id, fx.c1, { tenantId: fx.T });
    const c = await cart.getCart(fx.T, { customerId: fx.c1 });
    assert.equal(c.items.find((i) => i.productId === fx.products[0].id)?.quantity, 10);
  });
  it("tier minimum above one cart line (999) is refused", () => {
    assert.equal(validatePriceBreaks([{ minQty: 1000, price: 5 }], 10).ok, false);
    assert.equal(validatePriceBreaks([{ minQty: 999, price: 5 }], 10).ok, true);
  });
  it("a cart refuses the 101st distinct product", async () => {
    await withTenantContext(fx.T, async (tx) => {
      const cartRow = await tx.cart.create({ data: { tenantId: fx.T, customerId: fx.c2 }, select: { id: true } });
      const extra = await tx.product.createManyAndReturn({ data: Array.from({ length: cart.MAX_CART_LINES }, (_, i) => ({ tenantId: fx.T, categoryId: fx.cat, name: `f2128 ${i}`, description: "d", price: 1, stock: 5, images: [] })), select: { id: true } });
      await tx.cartItem.createMany({ data: extra.map((p) => ({ cartId: cartRow.id, productId: p.id, quantity: 1 })) });
    }, { timeout: 120_000, maxWait: 30_000 });
    const r = await cart.addToCart(fx.T, { customerId: fx.c2 }, fx.products[0].id, 1);
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.error, "cart_full");
  });
});
