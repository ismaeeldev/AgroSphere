// F-1377 (real Neon, THROWAWAY tenant, purged): the register lists a paid restricted-use sale with lot, qty, buyer and licence, and omits
// general-use lines and unpaid orders.
// Run: npx tsx --env-file=.env.local --test --test-force-exit tests/dashboard/fr-f1377-restricted-register-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { readRestrictedRegister } = await import("../../lib/orders/restricted-register");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-1377 restricted-use register", () => {
  it("lists paid restricted lines only, with lot, buyer and licence", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { regulatoryClass: "restricted_use", approvedLabelUrl: "https://example.com/label.pdf" } }));
    const paid = await H.mkOrder(fx, fx.c1, [[0, 2], [1, 1]], { status: "processing", total: 40, extra: { applicatorCredentialRef: "LIC-9" } });
    const unpaid = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "pending", total: 10 });
    await withTenantContext(fx.T, (tx) => tx.orderItem.updateMany({ where: { orderId: paid.id, productId: fx.products[0].id }, data: { lotNumber: "L-5" } }));
    const { rows } = await readRestrictedRegister(fx.T, new Date(Date.now() - 86_400_000), new Date(Date.now() + 86_400_000));
    assert.equal(rows.length, 1, JSON.stringify(rows));
    assert.equal(rows[0].orderId, paid.id);
    assert.equal(rows[0].quantity, 2);
    assert.equal(rows[0].lot, "L-5");
    assert.equal(rows[0].licence, "LIC-9");
    assert.ok(rows[0].buyerEmail.length > 0);
    assert.ok(!rows.some((r) => r.orderId === unpaid.id));
  });
});
