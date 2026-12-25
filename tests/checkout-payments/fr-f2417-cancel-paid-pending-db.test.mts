// F-2417 (real Neon, THROWAWAY tenant, fake Stripe client, purged): a pending order whose Checkout Session is already complete cannot be cancelled by the customer.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const H = await import("../helpers/audit-a.mts");
const { attemptCustomerCancellation } = await import("../../lib/orders/state-machine");
const fx = await H.seedTenant("standard", [10], [50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-2417 cancel a paid-but-pending order", () => {
  it("refused while the Session is complete; allowed while it is open", async () => {
    const { state } = await H.installFakeStripe();
    const paid = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "pending" });
    state.sessions.set(paid.session, { id: paid.session, status: "complete" });
    const refused = await attemptCustomerCancellation(paid.id, fx.c1);
    assert.equal(refused.success, false);
    assert.equal(refused.error, "payment_processing");
    assert.equal((await H.orderRow(fx, paid.id)).status, "pending");
    const open = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "pending" });
    state.sessions.set(open.session, { id: open.session, status: "open", url: "x" });
    const ok = await attemptCustomerCancellation(open.id, fx.c1);
    assert.equal(ok.success, true);
    assert.equal((await H.orderRow(fx, open.id)).status, "cancelled");
  });
});
