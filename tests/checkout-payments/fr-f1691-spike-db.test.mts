// F-1691 (real Neon, THROWAWAY tenant, purged): 10+ failed checkouts from distinct customers in an hour alert the store staff; fewer, or repeats by one customer, do not.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { runFailedPaymentSpikeForTenant, isFailedPaymentSpike } = await import("../../lib/checkout/failed-payment-spike");
const fx = await H.seedTenant("business", [10], [50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-1691 spike alert", () => {
  it("threshold is 10 distinct customers", () => { assert.equal(isFailedPaymentSpike(9), false); assert.equal(isFailedPaymentSpike(10), true); });
  it("repeats by one customer do not alert; ten distinct customers do, to staff only", async () => {
    const mails: { to: string[]; subject: string }[] = [];
    const deps = { sendEmail: async (m: { to: string[]; subject: string; html: string }) => { mails.push(m); }, now: () => new Date() };
    for (let i = 0; i < 6; i++) await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "payment_failed", total: 10 });
    assert.deepEqual(await runFailedPaymentSpikeForTenant(fx.T, deps), { alerted: false, reason: "below_threshold" });
    for (let i = 0; i < 9; i++) {
      const id = `${fx.c1}_x${i}`;
      await withTenantContext(fx.T, (tx) => tx.user.create({ data: { id, tenantId: fx.T, roles: ["customer"], name: "c", email: `${id}@audita.invalid`, passwordHash: "x" } }));
      await H.mkOrder(fx, id, [[0, 1]], { status: "payment_failed", total: 10 });
    }
    const out = await runFailedPaymentSpikeForTenant(fx.T, deps);
    assert.ok(out.alerted && out.distinctCustomers === 10 && out.recipients >= 1);
    assert.equal(mails.length, 1);
    assert.ok(!mails[0].to.some((e) => e.includes(fx.c1)), "customers are not emailed");
  });
});
