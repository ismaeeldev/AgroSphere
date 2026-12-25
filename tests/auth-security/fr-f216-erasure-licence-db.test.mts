// F-216 (real Neon, THROWAWAY tenant, purged): erasing a customer keeps the applicator licence reference of a RESTRICTED-USE sale (legal retention),
// drops it from orders without a restricted line, and scrubs name/address/tax id everywhere.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { eraseCustomerIdentityTx } = await import("../../lib/profile/delete-account");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-216 erasure keeps the licence of restricted sales", () => {
  it("retained for restricted, nulled otherwise, identity scrubbed", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { requiresApplicatorCredential: true, regulatoryClass: "restricted_use", approvedLabelUrl: "https://example.com/l.pdf" } }));
    const restricted = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "delivered", total: 10, extra: { applicatorCredentialRef: "LIC-777", customerTaxId: "TAX-1" } });
    const plain = await H.mkOrder(fx, fx.c1, [[1, 1]], { status: "delivered", total: 20, extra: { applicatorCredentialRef: "LIC-888", customerTaxId: "TAX-2" } });
    await withTenantContext(fx.T, (tx) => eraseCustomerIdentityTx(tx, fx.T, fx.c1));
    const rows = await withTenantContext(fx.T, (tx) => tx.order.findMany({ where: { id: { in: [restricted.id, plain.id] } }, select: { id: true, applicatorCredentialRef: true, customerTaxId: true, shippingAddress: true } }));
    const r = rows.find((x) => x.id === restricted.id)!, p = rows.find((x) => x.id === plain.id)!;
    assert.equal(r.applicatorCredentialRef, "LIC-777", "legal retention of the restricted sale's licence");
    assert.equal(p.applicatorCredentialRef, null, "no obligation: minimised");
    assert.equal(r.customerTaxId, null);
    assert.equal(p.customerTaxId, null);
    assert.equal((r.shippingAddress as { line1?: string }).line1, "");
  });
});
