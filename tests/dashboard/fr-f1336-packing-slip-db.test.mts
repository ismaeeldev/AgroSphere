// F-1336 (real Neon, THROWAWAY tenant, purged): the loader returns a PDF for a paid order of the tenant, nothing for pending, other tenants or unknown ids.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const H = await import("../helpers/audit-a.mts");
const { loadPackingSlipPdf } = await import("../../lib/orders/packing-slip-document");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-1336 packing slip loader", () => {
  it("scoping", async () => {
    const paid = await H.mkOrder(fx, fx.c1, [[0, 2], [1, 1]], { status: "processing", total: 40 });
    const pending = await H.mkOrder(fx, fx.c1, [[0, 1]], { status: "pending", total: 10 });
    const pdf = await loadPackingSlipPdf({ tenantId: fx.T, orderId: paid.id });
    assert.ok(pdf && pdf.subarray(0, 5).toString() === "%PDF-");
    assert.equal(await loadPackingSlipPdf({ tenantId: fx.T, orderId: pending.id }), null);
    assert.equal(await loadPackingSlipPdf({ tenantId: "other-tenant", orderId: paid.id }), null);
    assert.equal(await loadPackingSlipPdf({ tenantId: fx.T, orderId: "nope" }), null);
  });
});
