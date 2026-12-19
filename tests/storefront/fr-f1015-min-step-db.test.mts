// F-1015 (real Neon, THROWAWAY tenant, purged): minimum order quantity and pack multiples are enforced at checkout with clear messages; the database refuses 0.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { readCheckoutCart, findStockConflicts } = await import("../../lib/checkout/cart");
const { stockConflictMessage } = await import("../../lib/checkout/shared");
const fx = await H.seedTenant("business", [10, 20], [500, 500]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const check = async (qty: number) => { await H.fillCart(fx, fx.c1, [[0, qty]]); return findStockConflicts((await readCheckoutCart(fx.T, fx.c1))!.lines); };
describe("F-1015 minimum and pack multiple", () => {
  it("messages", () => {
    assert.equal(stockConflictMessage({ available: 5, reason: "min" }), "Minimum order is 5 — update quantity to continue");
    assert.equal(stockConflictMessage({ available: 12, reason: "step" }), "Sold in packs of 12 — update quantity to continue");
  });
  it("min 5 and packs of 5: 3 -> min, 7 -> step, 10 ok", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { minQtyPerOrder: 5, qtyStep: 5 } }));
    assert.deepEqual((await check(3)).map((c) => c.reason), ["min"]);
    assert.deepEqual((await check(7)).map((c) => [c.reason, c.available]), [["step", 5]]);
    assert.equal((await check(10)).length, 0);
    assert.equal((await check(5)).length, 0);
  });
  it("the database refuses zero", async () => {
    await assert.rejects(() => withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[1].id }, data: { qtyStep: 0 } })));
    await assert.rejects(() => withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[1].id }, data: { minQtyPerOrder: 0 } })));
  });
});
