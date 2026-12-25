// F-3604 (real Neon, THROWAWAY tenant, purged): a return is marked refunded only after a refund made AFTER it was approved.
// An earlier goodwill refund on the same order does not settle the return.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { resolveReturnRequest } = await import("../../lib/returns/server");

const fx = await H.seedTenant("standard", [10, 20], [50, 50]);
await prisma.tenant.update({ where: { id: fx.T }, data: { returnWindowDays: 14 } });
const actor = { id: fx.om, nameSnapshot: "f3604 om" };
const send = async () => undefined;

after(async () => {
  await H.purgeAll(fx.T);
  await prisma.$disconnect();
});

describe("F-3604 return refunded needs a refund after approval", () => {
  it("an earlier 1.00 goodwill refund does not settle an approved return; a later refund does", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered", pi: `pi_f3604_${fx.sub}`, total: 200, refunded: 1 });
    const rr = await withTenantContext(fx.T, (tx) => tx.returnRequest.create({ data: { tenantId: fx.T, orderId: o.id, customerId: fx.c1, reason: "damaged", status: "new" }, select: { id: true } }));
    const approved = await resolveReturnRequest(fx.T, actor, rr.id, { status: "approved" }, { send });
    assert.ok(approved.ok, JSON.stringify(approved));

    const early = await resolveReturnRequest(fx.T, actor, rr.id, { status: "refunded" }, { send });
    assert.equal(early.ok, false);
    assert.ok(!early.ok && early.error === "refund_not_issued", JSON.stringify(early));
    const row = await withTenantContext(fx.T, (tx) => tx.returnRequest.findUniqueOrThrow({ where: { id: rr.id } }));
    assert.equal(row.status, "approved");

    // The charge.refunded webhook raises the order's cumulative refund after approval.
    await withTenantContext(fx.T, (tx) => tx.order.update({ where: { id: o.id }, data: { refundedAmount: 50 } }));
    const later = await resolveReturnRequest(fx.T, actor, rr.id, { status: "refunded" }, { send });
    assert.ok(later.ok, JSON.stringify(later));
  });
});
