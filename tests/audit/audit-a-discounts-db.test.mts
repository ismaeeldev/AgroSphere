// audit-a: discounts / coupons - plan gating, validation order, limits, stacking math and concurrent redemption (real Neon, THROWAWAY tenants tag auda, purged).
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-discounts-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";

const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { validateDiscountCode } = await import("../../lib/discounts/validate");
const { applyDiscountToLineItems } = await import("../../lib/discounts/apply");
const { handlePaymentConfirmation } = await import("../../lib/stripe/handlers/payment-confirmation");
const { inngest } = await import("../../lib/inngest/client");
const { getStripe } = await import("../../lib/stripe/client");

await H.captureEmails();
(inngest as unknown as { send: unknown }).send = async () => ({ ids: [] });
(getStripe() as unknown as { paymentIntents: { retrieve: unknown } }).paymentIntents.retrieve = async () => { throw Object.assign(new Error("fake"), { type: "StripeInvalidRequestError", statusCode: 404 }); };

const std = await H.seedTenant("standard", [10, 20], [100, 100]);
const startup = await H.seedTenant("startup", [10], [100]);
const mk = (T: string, data: Record<string, unknown>) => withTenantContext(T, (tx) => tx.discount.create({ data: { tenantId: T, type: "percentage", value: 10, ...data } as never }));

after(async () => {
  await H.purgeAll(std.T);
  await H.purgeAll(startup.T);
  await prisma.$disconnect();
});

describe("A-008 a downgraded (Startup) tenant must not keep honouring discount codes", () => {
  it("validateDiscountCode: valid on Standard, refused on Startup (leftover codes never apply, like volume pricing and bundles)", async () => {
    await mk(std.T, { code: "KEEP10" });
    await mk(startup.T, { code: "LEFT10" });
    assert.equal((await validateDiscountCode(std.T, "keep10", 50, std.c1)).valid, true);
    const r = await validateDiscountCode(startup.T, "left10", 50, startup.c1);
    assert.equal(r.valid, false);
    assert.ok(!r.valid && r.reason === "inactive");
  });
});

describe("validation order and boundaries", () => {
  it("not_found > inactive > expired > not_started > usage > per-customer > minimum", async () => {
    const now = Date.now();
    await mk(std.T, { code: "OFF", isActive: false, expiryDate: new Date(now - 1000) });
    await mk(std.T, { code: "EXP", expiryDate: new Date(now - 1) });
    await mk(std.T, { code: "FUT", startDate: new Date(now + 60_000) });
    await mk(std.T, { code: "USED", usageLimitGlobal: 3, redemptionsUsed: 3 });
    await mk(std.T, { code: "MIN", minimumOrderValue: 100 });
    const reason = async (code: string, subtotal = 500) => { const r = await validateDiscountCode(std.T, code, subtotal, std.c1); return r.valid ? "valid" : r.reason; };
    assert.equal(await reason("NOPE"), "not_found");
    assert.equal(await reason("OFF"), "inactive", "deactivated wins over expired");
    assert.equal(await reason("EXP"), "expired");
    assert.equal(await reason("FUT"), "not_started");
    assert.equal(await reason("USED"), "usage_limit_reached");
    assert.equal(await reason("MIN", 99.99), "below_minimum_order");
    assert.equal(await reason("MIN", 100), "valid", "minimum is inclusive");
    assert.equal(await reason("   "), "not_found");
  });
});

describe("stacking and rounding (pure)", () => {
  const line = (id: string, unit: number, qty: number, vol: number | null = null) => ({ productId: id, categoryId: "c", unitPrice: unit, quantity: qty, volumeUnitPrice: vol });
  it("coupon and volume price never compound: the better single reduction per line wins", () => {
    const r = applyDiscountToLineItems({ type: "percentage", value: 10, scope: "store_wide", scopeIds: [] }, [line("a", 10, 10, 8), line("b", 10, 1, null)]);
    assert.equal(r.lines[0].appliedReduction, "volume");
    assert.equal(r.lines[0].finalTotal, 80);
    assert.equal(r.lines[1].appliedReduction, "coupon");
    assert.equal(r.lines[1].finalTotal, 9);
    assert.equal(r.finalSubtotal, 89);
  });
  it("shares always sum to the (capped) coupon: odd cents, a fixed coupon larger than the cart, a 100% coupon, zero-priced lines", () => {
    const items = [line("a", 0.33, 3), line("b", 19.99, 1), line("c", 0.01, 7), line("z", 0, 5)];
    const pct = applyDiscountToLineItems({ type: "percentage", value: 33.33, scope: "store_wide", scopeIds: [] }, items);
    const listC = Math.round(pct.listSubtotal * 100);
    assert.equal(Math.round((pct.listSubtotal - pct.finalSubtotal) * 100), Math.round(pct.couponDiscountTotal * 100));
    assert.equal(Math.round(pct.couponDiscountTotal * 100), Math.round((listC * 33.33) / 100));
    const huge = applyDiscountToLineItems({ type: "fixed", value: 1000, scope: "store_wide", scopeIds: [] }, items);
    assert.equal(huge.finalSubtotal, 0);
    assert.equal(huge.couponDiscountTotal, huge.listSubtotal, "a fixed coupon can never take more than the cart");
    assert.ok(huge.lines.every((l) => l.finalTotal >= 0));
    const full = applyDiscountToLineItems({ type: "percentage", value: 100, scope: "store_wide", scopeIds: [] }, items);
    assert.equal(full.finalSubtotal, 0);
    assert.equal(applyDiscountToLineItems(null, items).couponApplied, false);
  });
  it("a product-scoped code never discounts a bundle line", () => {
    const r = applyDiscountToLineItems({ type: "percentage", value: 50, scope: "products", scopeIds: ["a"] }, [line("a", 10, 1), { productId: "bundle1", categoryId: "", unitPrice: 30, quantity: 1, volumeUnitPrice: null, isBundle: true }]);
    assert.equal(r.finalSubtotal, 35);
  });
});

describe("concurrent redemption", () => {
  it("a global limit of 1 across 4 simultaneous paid orders: exactly one redemption, the others complete at the charged price with a staff note", async () => {
    const d = await mk(std.T, { code: "RACE1", type: "fixed", value: 1, usageLimitGlobal: 1, usageLimitPerCustomer: null });
    const os = [];
    for (let i = 0; i < 4; i++) os.push(await H.mkOrder(std, i % 2 ? std.c1 : std.c2, [[1, 1]], { discountId: d.id, discountAmount: 1 }));
    await Promise.all(os.map((o, i) => H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, `pi_${std.sub}_r1_${i}`, 1900)))));
    const row = await withTenantContext(std.T, (tx) => tx.discount.findUniqueOrThrow({ where: { id: d.id } }));
    assert.equal(row.redemptionsUsed, 1);
    assert.equal(await withTenantContext(std.T, (tx) => tx.discountRedemption.count({ where: { discountId: d.id } })), 1);
    const statuses = await Promise.all(os.map(async (o) => (await H.orderRow(std, o.id)).status));
    assert.ok(statuses.every((s) => s === "payment_confirmed"), "every paid order is confirmed whatever the redemption outcome");
  });
  it("a per-customer limit of 1 for the SAME customer across 4 simultaneous orders: exactly one redemption", async () => {
    const d = await mk(std.T, { code: "PERC1", type: "fixed", value: 1, usageLimitGlobal: null, usageLimitPerCustomer: 1 });
    const os = [];
    for (let i = 0; i < 4; i++) os.push(await H.mkOrder(std, std.c1, [[1, 1]], { discountId: d.id, discountAmount: 1 }));
    await Promise.all(os.map((o, i) => H.retrying(() => handlePaymentConfirmation(H.sessionEvent(o.id, o.session, `pi_${std.sub}_r2_${i}`, 1900)))));
    assert.equal(await withTenantContext(std.T, (tx) => tx.discountRedemption.count({ where: { discountId: d.id, customerId: std.c1 } })), 1);
    assert.equal((await withTenantContext(std.T, (tx) => tx.discount.findUniqueOrThrow({ where: { id: d.id } }))).redemptionsUsed, 1);
  });
});
