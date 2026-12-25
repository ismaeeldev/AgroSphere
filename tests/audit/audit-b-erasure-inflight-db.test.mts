// Audit B-001 (SD-314) regression: account erasure must be refused while the customer has an in-flight order, and must scrub once closed.
// Needs a throwaway demo tenant (scripts/storefront/commerce3-throwaway.mts create -> subdomain cmrc3). Run: npx tsx --env-file=.env.local tests/audit/audit-b-erasure-inflight-db.test.mts
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../../lib/prisma";
import { withTenantContext } from "../../lib/auth-db";
import { deleteCustomerAccount, countInFlightOrders } from "../../lib/profile/delete-account";

const tag = "ab1" + Date.now().toString(36);
let tenantId = "";
let userId = "";
let orderId = "";
const email = `${tag}@example.test`;
const W = <T,>(f: Parameters<typeof withTenantContext<T>>[1]) => withTenantContext<T>(tenantId, f);

describe("audit B erasure vs in-flight orders", () => {
  it("setup", async () => {
    const t = await prisma.tenant.findFirstOrThrow({ where: { subdomain: process.env.AUDIT_B_SUB || "cmrc3", isDemo: true }, select: { id: true } });
    tenantId = t.id;
    const u = await W((tx) => tx.user.create({ data: { tenantId, roles: ["customer"], name: "Erase Me", email, emailVerified: new Date() }, select: { id: true } }));
    userId = u.id;
    const p = await W((tx) => tx.product.findFirstOrThrow({ where: { tenantId }, select: { id: true } }));
    const o = await W((tx) =>
      tx.order.create({
        data: { tenantId, customerId: userId, status: "processing", subtotal: 5, tax: 0, total: 5, currency: "USD", applicationFeeAmount: 0, shippingAddress: { fullName: "Erase Me", phone: "1", line1: "9 Ship Rd", city: "X", country: "Kenya" }, items: { create: [{ productId: p.id, name: "x", price: 5, quantity: 1 }] } },
        select: { id: true },
      })
    );
    orderId = o.id;
  });
  it("refuses erasure while an order is processing, address untouched", async () => {
    assert.equal(await W((tx) => countInFlightOrders(tx, tenantId, userId)), 1);
    const r = await deleteCustomerAccount(tenantId, userId, email);
    assert.deepEqual(r, { ok: false, reason: "open_orders" });
    const o = await W((tx) => tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { shippingAddress: true } }));
    assert.equal((o.shippingAddress as { line1: string }).line1, "9 Ship Rd");
    const u = await W((tx) => tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } }));
    assert.equal(u.email, email);
  });
  it("erases once the order is delivered, scrubbing the address", async () => {
    await W((tx) => tx.order.update({ where: { id: orderId }, data: { status: "delivered" } }));
    assert.equal(await W((tx) => countInFlightOrders(tx, tenantId, userId)), 0);
    const r = await deleteCustomerAccount(tenantId, userId, email);
    assert.deepEqual(r, { ok: true });
    const o = await W((tx) => tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { shippingAddress: true } }));
    assert.equal((o.shippingAddress as { line1: string }).line1, "");
  });
  after(async () => {
    await W(async (tx) => {
      await tx.orderItem.deleteMany({ where: { orderId } });
      await tx.order.deleteMany({ where: { id: orderId } });
      await tx.user.deleteMany({ where: { id: userId } });
    }).catch(() => {});
    await prisma.$disconnect();
  });
});
