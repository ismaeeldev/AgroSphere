// F-1691 (real Neon, THROWAWAY tenant, purged): five failed payments in the last hour block a customer's checkout; old or fewer do not.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const H = await import("../helpers/audit-a.mts");
const { recentFailedPayments, tooManyFailedPayments, FAILED_PAYMENT_LIMIT } = await import("../../lib/checkout/card-testing");
const fx = await H.seedTenant("business", [10], [50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-1691 card-testing guard", () => {
  it("counts only recent payment_failed orders of that customer", async () => {
    for (let i = 0; i < FAILED_PAYMENT_LIMIT - 1; i++) await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "payment_failed", total: 10 });
    await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "pending", total: 10 });
    await H.mkOrder(fx, fx.c2, [[0, 1]], { status: "payment_failed", total: 10 });
    assert.equal(tooManyFailedPayments(await recentFailedPayments(fx.T, fx.c1)), false, "4 declines is still normal");
    await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "payment_failed", total: 10 });
    assert.equal(tooManyFailedPayments(await recentFailedPayments(fx.T, fx.c1)), true);
    assert.equal(tooManyFailedPayments(await recentFailedPayments(fx.T, fx.c2)), false);
    assert.equal(await recentFailedPayments(fx.T, fx.c1, new Date(Date.now() + 2 * 3_600_000)), 0, "an hour later the block lifts");
  });
  it("route applies it with a 429", () => {
    const r = readFileSync(new URL("../../app/api/storefront/checkout/create-session/route.ts", import.meta.url), "utf8");
    assert.ok(r.includes("tooManyFailedPayments(await recentFailedPayments(") && r.includes("too_many_failed_payments") && r.includes("429"));
  });
});
