// F-1317 (real Neon, THROWAWAY tenant, purged): the regulatory class and label are snapshotted on the order line; changing the product later does not rewrite history.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { snapshotLots } = await import("../../lib/orders/snapshot-lot");
const { readRestrictedRegister } = await import("../../lib/orders/restricted-register");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-1317 regulatory snapshot", () => {
  it("history keeps what was sold after the product is reclassified", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { regulatoryClass: "restricted_use", approvedLabelUrl: "https://example.com/label-v1.pdf", lotNumber: "L-9" } }));
    const o = await H.mkOrder(fx, fx.c1, [[0, 2]], { status: "delivered", total: 20 });
    await withTenantContext(fx.T, (tx) => snapshotLots(tx, o.id));
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { regulatoryClass: "general_use", approvedLabelUrl: null, lotNumber: "L-10" } }));
    const item = await withTenantContext(fx.T, (tx) => tx.orderItem.findFirstOrThrow({ where: { orderId: o.id } }));
    assert.equal(item.regulatoryClass, "restricted_use");
    assert.equal(item.approvedLabelUrl, "https://example.com/label-v1.pdf");
    assert.equal(item.lotNumber, "L-9");
    await withTenantContext(fx.T, (tx) => snapshotLots(tx, o.id)); // re-running never overwrites
    assert.equal((await withTenantContext(fx.T, (tx) => tx.orderItem.findFirstOrThrow({ where: { orderId: o.id } }))).lotNumber, "L-9");
    const reg = await readRestrictedRegister(fx.T, new Date(Date.now() - 86_400_000), new Date(Date.now() + 86_400_000));
    assert.deepEqual(reg.rows.map((r) => r.orderId), [o.id], "register still lists the sale as restricted-use");
  });
});
