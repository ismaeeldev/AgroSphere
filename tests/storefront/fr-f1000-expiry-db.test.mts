// F-1000 (real Neon, THROWAWAY tenant, purged): a product whose stock expired yesterday is not sellable at checkout; today's date still is.
// Run: npx tsx --env-file=.env.local --test --test-force-exit tests/storefront/fr-f1000-expiry-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { readCheckoutCart, findStockConflicts } = await import("../../lib/checkout/cart");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-1000 expired stock", () => {
  it("expired -> unavailable conflict; not yet expired -> sellable", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { stockExpiryDate: new Date(day(-1)), lotNumber: "L-1" } }));
    await H.fillCart(fx, fx.c1, [[0, 1], [1, 1]]);
    const cart = await readCheckoutCart(fx.T, fx.c1);
    const conflicts = findStockConflicts(cart!.lines);
    assert.deepEqual(conflicts.map((c) => [c.productId, c.reason]), [[fx.products[0].id, "unavailable"]]);
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { stockExpiryDate: new Date(day(0)) } }));
    assert.equal(findStockConflicts((await readCheckoutCart(fx.T, fx.c1))!.lines).length, 0);
  });
});
