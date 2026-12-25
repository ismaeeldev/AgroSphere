import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { parseCancelReason } from "../../lib/orders/cancel-reasons";

const { prisma } = await import("../../lib/prisma");
const { inngest } = await import("../../lib/inngest/client");
const H = await import("../helpers/audit-a.mts");
const sm = await import("../../lib/orders/state-machine");
const { saveCancelReason } = await import("../../lib/orders/save-cancel-reason");
await H.captureEmails();
(inngest as unknown as { send: unknown }).send = async () => ({ ids: ["x"] });
const fx = await H.seedTenant("standard", [10], [50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });

describe("F-1085 optional cancellation reason", () => {
  it("only known categories parse", () => {
    assert.equal(parseCancelReason("changed_mind"), "changed_mind");
    assert.equal(parseCancelReason("<script>"), null);
    assert.equal(parseCancelReason(undefined), null);
  });
  it("is saved on a customer-cancelled order, first write wins", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "pending" });
    const r = await sm.attemptCustomerCancellation(o.id, fx.c1);
    assert.equal(r.success, true, JSON.stringify(r));
    assert.equal(await saveCancelReason(fx.T, o.id, fx.c1, "found_cheaper"), 1);
    assert.equal(await saveCancelReason(fx.T, o.id, fx.c1, "other"), 0);
    assert.equal((await H.orderRow(fx, o.id)).cancelReason, "found_cheaper");
  });
  it("is not written on an order that was not customer-cancelled", async () => {
    const o = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "pending" });
    assert.equal(await saveCancelReason(fx.T, o.id, fx.c1, "other"), 0);
  });
});
