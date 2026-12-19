// F-2739 (real Neon, THROWAWAY tenant, purged): account erasure clears the crop-photo references and returns their URLs for destruction (with the invoice PDFs).
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { eraseCustomerIdentityTx } = await import("../../lib/profile/delete-account");
const fx = await H.seedTenant("business", [10], [50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-2739 erasure removes crop photos", () => {
  it("2 diagnoses -> imageUrl null and both URLs returned for destruction", async () => {
    const urls = ["https://res.cloudinary.com/x/image/authenticated/s--a--/v1/diag/1.jpg", "https://res.cloudinary.com/x/image/authenticated/s--b--/v1/diag/2.jpg"];
    await withTenantContext(fx.T, async (tx) => {
      for (const u of urls) await tx.diagnosisRequest.create({ data: { tenantId: fx.T, userId: fx.c2, imageUrl: u, kindwiseResponse: {}, status: "complete" } });
    });
    const returned = await withTenantContext(fx.T, (tx) => eraseCustomerIdentityTx(tx, fx.T, fx.c2));
    for (const u of urls) assert.ok(returned.includes(u), u);
    const rows = await withTenantContext(fx.T, (tx) => tx.diagnosisRequest.findMany({ where: { tenantId: fx.T, imageUrl: { in: urls } } }));
    assert.equal(rows.length, 0, "no row still references the photo");
    const left = await withTenantContext(fx.T, (tx) => tx.diagnosisRequest.findMany({ where: { tenantId: fx.T }, select: { userId: true, imageUrl: true } }));
    assert.ok(left.every((r) => r.userId === null && r.imageUrl === null));
  });
});
