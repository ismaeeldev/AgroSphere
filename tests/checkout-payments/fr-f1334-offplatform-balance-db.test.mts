// F-1334 (real Neon, THROWAWAY tenant, purged): an off-platform order can be created with a deposit; further payments are recorded (capped, audited); Stripe orders are not eligible.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { createManualOrder, manualOrderSchema } = await import("../../lib/orders/manual-order");
const { recordOffPlatformPayment, balanceDue } = await import("../../lib/orders/off-platform-payment");
const fx = await H.seedTenant("business", [10, 20], [500, 500]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const actor = () => ({ id: fx.om, nameSnapshot: "audit om" });
const input = (over: Record<string, unknown> = {}) => manualOrderSchema.parse({ customer: { mode: "existing", customerId: fx.c1 }, items: [{ productId: fx.products[0].id, quantity: 10 }], shippingAddress: { line1: "1 Rd", line2: "", city: "T", region: "", postalCode: "", country: "US", phone: "" }, applicatorCredentialRef: "", paymentMethod: "off_platform", paymentNote: "deposit in cash", ...over });
describe("F-1334 off-platform balance", () => {
  it("deposit, partial payment, over-payment refused, paid in full", async () => {
    const r = await createManualOrder({ tenantId: fx.T, input: input({ amountReceived: 40 }), actor: actor() });
    let o = await H.orderRow(fx, r.orderId);
    assert.equal(Number(o.total), 100);
    assert.equal(Number(o.offPlatformReceived), 40);
    assert.equal(balanceDue(o.total, o.offPlatformReceived), 60);
    assert.deepEqual(await recordOffPlatformPayment(fx.T, r.orderId, 25, "cash at counter", actor()), { ok: true, received: 65, balance: 35 });
    const over = await recordOffPlatformPayment(fx.T, r.orderId, 50, "x", actor());
    assert.ok(!over.ok && over.code === "too_much");
    assert.ok((await recordOffPlatformPayment(fx.T, r.orderId, 0, "x", actor())).ok === false);
    assert.deepEqual(await recordOffPlatformPayment(fx.T, r.orderId, 35, "bank transfer ref 123", actor()), { ok: true, received: 100, balance: 0 });
    const again = await recordOffPlatformPayment(fx.T, r.orderId, 1, "x", actor());
    assert.ok(!again.ok && again.code === "already_paid");
    const notes = await withTenantContext(fx.T, (tx) => tx.orderNote.findMany({ where: { orderId: r.orderId } }));
    assert.ok(notes.some((n) => n.body.includes("Payment received: 35.00")));
    const audits = await withTenantContext(fx.T, (tx) => tx.auditLog.count({ where: { tenantId: fx.T, action: "offplatform_payment_recorded" as never, targetId: r.orderId } }));
    assert.equal(audits, 2);
  });
  it("omitted amount = paid in full; Stripe orders are not eligible; the database caps received at the total", async () => {
    const full = await createManualOrder({ tenantId: fx.T, input: input(), actor: actor() });
    const f = await H.orderRow(fx, full.orderId);
    assert.equal(balanceDue(f.total, f.offPlatformReceived), 0);
    const stripeOrder = await H.mkOrder(fx, fx.c1, [[1, 1]], { status: "processing", total: 20 });
    const r = await recordOffPlatformPayment(fx.T, stripeOrder.id, 5, "x", actor());
    assert.ok(!r.ok && r.code === "not_off_platform");
    await assert.rejects(() => withTenantContext(fx.T, (tx) => tx.$executeRaw`UPDATE "Order" SET "offPlatformReceived" = total + 1 WHERE id = ${full.orderId}`));
  });
  it("route and form wiring", () => {
    const r = readFileSync(new URL("../../app/api/dashboard/orders/[id]/record-payment/route.ts", import.meta.url), "utf8");
    assert.ok(r.includes("guardOrdersRoute") && r.includes("withCsrfCheck") && r.includes("recordOffPlatformPayment"));
    assert.ok(readFileSync(new URL("../../components/dashboard/orders/ManualOrderForm.tsx", import.meta.url), "utf8").includes("Amount received now"));
  });
});
