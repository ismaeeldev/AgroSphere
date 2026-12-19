// F-2405 (real Neon, THROWAWAY tenant, purged): a paid order removes exactly the ordered quantity from the cart.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { clearPurchasedFromCart } = await import("../../lib/cart/purge-purchased");
const fx = await H.seedTenant("standard", [10, 20], [500, 500]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-2405 cart purge by quantity", () => {
  it("keeps the extra units and deletes fully bought lines", async () => {
    await H.fillCart(fx, fx.c1, [[0, 8], [1, 2]]);
    const o = await H.mkOrder(fx, fx.c1, [[0, 5], [1, 2]]);
    await withTenantContext(fx.T, (tx) => clearPurchasedFromCart(tx, fx.T, fx.c1, o.id));
    const left = await withTenantContext(fx.T, (tx) => tx.cartItem.findMany({ where: { cart: { tenantId: fx.T, customerId: fx.c1 } }, select: { productId: true, quantity: true } }));
    assert.deepEqual(left, [{ productId: fx.products[0].id, quantity: 3 }]);
  });
});
