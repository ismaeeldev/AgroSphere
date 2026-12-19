// F-1379 (real Neon, THROWAWAY tenant, purged): an expired dealer licence makes restricted-use lines unsellable at checkout; general-use stay sellable.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { readCheckoutCart, findStockConflicts } = await import("../../lib/checkout/cart");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const day = (o: number) => new Date(Date.now() + o * 86_400_000).toISOString().slice(0, 10);
describe("F-1379 expired dealer licence", () => {
  it("restricted line blocked when expired, allowed when valid or unset", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { regulatoryClass: "restricted_use", approvedLabelUrl: "https://example.com/l.pdf" } }));
    await H.fillCart(fx, fx.c1, [[0, 1], [1, 1]]);
    await prisma.tenant.update({ where: { id: fx.T }, data: { dealerLicenceNo: "PD-1", dealerLicenceExpiry: new Date(day(-1)) } });
    const c1 = findStockConflicts((await readCheckoutCart(fx.T, fx.c1))!.lines);
    assert.deepEqual(c1.map((c) => [c.productId, c.reason]), [[fx.products[0].id, "unavailable"]]);
    await prisma.tenant.update({ where: { id: fx.T }, data: { dealerLicenceExpiry: new Date(day(30)) } });
    assert.equal(findStockConflicts((await readCheckoutCart(fx.T, fx.c1))!.lines).length, 0);
    await prisma.tenant.update({ where: { id: fx.T }, data: { dealerLicenceExpiry: null } });
    assert.equal(findStockConflicts((await readCheckoutCart(fx.T, fx.c1))!.lines).length, 0);
  });
});
