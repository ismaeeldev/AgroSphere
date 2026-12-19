// F-2733 (real Neon, THROWAWAY tenant, purged): an automatic diagnosis recommendation never shows a product whose label lists crops,
// because the diagnosis does not know the farmer's crop. A product with no crop list is still recommendable.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { findRecommendedProducts } = await import("../../lib/diagnosis/match");
const fx = await H.seedTenant("business", [10, 20], [50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-2733 diagnosis recommendations need a crop-free label", () => {
  it("a wheat-only fungicide is not recommended for a blight result; a crop-free one is", async () => {
    await withTenantContext(fx.T, async (tx) => {
      await tx.product.updateMany({ where: { tenantId: fx.T }, data: { roleTag: "fungal" } });
      await tx.product.update({ where: { id: fx.products[0].id }, data: { targetCrops: ["Wheat"], rating: 5 } });
      await tx.product.update({ where: { id: fx.products[1].id }, data: { targetCrops: [], rating: 3 } });
    });
    const rows = await withTenantContext(fx.T, (tx) => findRecommendedProducts(tx, fx.T, "fungal_blight"));
    const ids = rows.map((p) => p.id);
    assert.ok(!ids.includes(fx.products[0].id), "wheat-only product must not be recommended for an unknown crop");
    assert.ok(ids.includes(fx.products[1].id), "crop-free product is still recommendable");
  });
});
