// F-1401 (real Neon, THROWAWAY tenant, purged): manual orders use the volume tier price (Standard+), carry staff-entered tax and a reasoned discount; invalid combinations are refused.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { createManualOrder, manualOrderSchema } = await import("../../lib/orders/manual-order");
const fx = await H.seedTenant("business", [10, 20], [500, 500]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
const actor = () => ({ id: fx.om, nameSnapshot: "audit om" });
const base = (items: { productId: string; quantity: number }[], over: Record<string, unknown> = {}) => manualOrderSchema.parse({
  customer: { mode: "existing", customerId: fx.c1 }, items,
  shippingAddress: { line1: "1 Rd", line2: "", city: "T", region: "", postalCode: "", country: "US", phone: "" },
  applicatorCredentialRef: "", paymentMethod: "off_platform", paymentNote: "cash", ...over,
});
describe("F-1401 manual order pricing", () => {
  it("tier price, tax and discount", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { priceBreaks: [{ minQty: 50, price: 8 }] } }));
    const r = await createManualOrder({ tenantId: fx.T, input: base([{ productId: fx.products[0].id, quantity: 50 }], { taxAmount: 40, discountAmount: 20, discountReason: "loyal dealer" }), actor: actor() });
    const o = await H.orderRow(fx, r.orderId);
    assert.equal(Number(o.subtotal), 400, "50 x tier price 8, not list 10");
    assert.equal(Number(o.discountAmount), 20);
    assert.equal(Number(o.tax), 40);
    assert.equal(Number(o.total), 420, "400 - 20 + 40");
    const items = await withTenantContext(fx.T, (tx) => tx.orderItem.findMany({ where: { orderId: r.orderId } }));
    assert.equal(Number(items[0].price), 8);
  });
  it("below the tier quantity is list price; a discount needs a reason and cannot exceed the subtotal", async () => {
    const r = await createManualOrder({ tenantId: fx.T, input: base([{ productId: fx.products[0].id, quantity: 5 }]), actor: actor() });
    assert.equal(Number((await H.orderRow(fx, r.orderId)).total), 50);
    assert.throws(() => base([{ productId: fx.products[0].id, quantity: 1 }], { discountAmount: 5 }), /reason/i);
    await assert.rejects(() => createManualOrder({ tenantId: fx.T, input: base([{ productId: fx.products[0].id, quantity: 1 }], { discountAmount: 500, discountReason: "x" }), actor: actor() }), (e: unknown) => (e as { code?: string }).code === "discount_too_large");
    assert.throws(() => base([{ productId: fx.products[0].id, quantity: 1 }], { taxAmount: -1 }));
  });
});
