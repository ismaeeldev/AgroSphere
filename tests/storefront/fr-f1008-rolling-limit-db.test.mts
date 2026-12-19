// F-1008: rolling 30-day per-customer / per-licence limit (pure decision + real DB sums on a throwaway tenant).
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { checkRollingLimits, findRollingLimitConflicts, rollingLimitMessage } = await import("../../lib/checkout/rolling-limit");
const fx = await H.seedTenant("business", [10, 20], [500, 500]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const DAY = 24 * 3600 * 1000;
describe("F-1008 rolling 30-day limit", () => {
  it("pure: over the cap is a conflict with the remaining allowance", () => {
    const c = findRollingLimitConflicts(new Map([["a", 4]]), [{ id: "a", name: "A", maxQtyPer30Days: 10 }], new Map([["a", 7]]));
    assert.equal(c.length, 1);
    assert.equal(c[0].remaining, 3);
    assert.match(rollingLimitMessage(c[0]), /at most 3/);
    assert.equal(findRollingLimitConflicts(new Map([["a", 3]]), [{ id: "a", name: "A", maxQtyPer30Days: 10 }], new Map([["a", 7]])).length, 0);
  });
  it("DB: counts this customer's recent orders, by licence too; ignores old, cancelled and other customers", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { maxQtyPer30Days: 10 } }));
    await H.mkOrder(fx, fx.c1, [[0, 6]], { status: "payment_confirmed" });
    await H.mkOrder(fx, fx.c1, [[0, 50]], { status: "cancelled" });
    await H.mkOrder(fx, fx.c1, [[0, 50]], { status: "delivered", createdAt: new Date(Date.now() - 40 * DAY) });
    await H.mkOrder(fx, fx.c2, [[0, 3]], { status: "payment_confirmed", extra: { applicatorCredentialRef: "LIC-12345" } });
    const p0 = fx.products[0].id;
    assert.equal((await checkRollingLimits(fx.T, fx.c1, null, [{ productId: p0, quantity: 4 }], [])).length, 0); // 6+4 = 10 ok
    const over = await checkRollingLimits(fx.T, fx.c1, null, [{ productId: p0, quantity: 5 }], []);
    assert.equal(over.length, 1);
    assert.equal(over[0].already, 6);
    assert.equal(over[0].remaining, 4);
    // same licence under another customer: c1's 6 + licence order 3 = 9, so 2 more is over
    assert.equal((await checkRollingLimits(fx.T, fx.c1, "LIC-12345", [{ productId: p0, quantity: 2 }], [])).length, 1);
    // bundle constituents count
    assert.equal((await checkRollingLimits(fx.T, fx.c1, null, [], [{ quantity: 3, constituents: [{ productId: p0, quantity: 2 }] }])).length, 1);
    // uncapped product never conflicts
    assert.equal((await checkRollingLimits(fx.T, fx.c1, null, [{ productId: fx.products[1].id, quantity: 400 }], [])).length, 0);
  });
});
