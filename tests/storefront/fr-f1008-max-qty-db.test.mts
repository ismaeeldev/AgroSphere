// F-1008: a product's per-order cap is enforced at checkout with a clear message (pure + throwaway-tenant DB check).
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { readCheckoutCart, findStockConflicts } = await import("../../lib/checkout/cart");
const { stockConflictMessage } = await import("../../lib/checkout/shared");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-1008 max quantity per order", () => {
  it("message names the limit", () => {
    assert.equal(stockConflictMessage({ available: 5, reason: "limit" }), "Limited to 5 per order — update quantity to continue");
  });
  it("6 of a max-5 product is a limit conflict; 5 is fine; no cap means no conflict", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { maxQtyPerOrder: 5 } }));
    await H.fillCart(fx, fx.c1, [[0, 6], [1, 30]]);
    const c1 = findStockConflicts((await readCheckoutCart(fx.T, fx.c1))!.lines);
    assert.deepEqual(c1.map((c) => [c.productId, c.available, c.requested, c.reason]), [[fx.products[0].id, 5, 6, "limit"]]);
    await H.fillCart(fx, fx.c1, [[0, 5], [1, 30]]);
    assert.equal(findStockConflicts((await readCheckoutCart(fx.T, fx.c1))!.lines).length, 0);
  });
  it("the database refuses a cap below 1", async () => {
    await assert.rejects(() => withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[1].id }, data: { maxQtyPerOrder: 0 } })));
  });
});
