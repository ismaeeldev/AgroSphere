// F-2732 (real Neon, THROWAWAY tenant, purged): diagnosis recommendations skip out-of-stock and expired products and still fill the cards from in-stock ones.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const { findRecommendedProducts } = await import("../../lib/diagnosis/match");
const fx = await H.seedTenant("business", [10, 20, 30, 40], [50, 50, 50, 50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-2732 recommendations respect stock", () => {
  it("out-of-stock and expired products are never recommended", async () => {
    await withTenantContext(fx.T, async (tx) => {
      await tx.product.updateMany({ where: { tenantId: fx.T }, data: { roleTag: "fungal" } });
      await tx.product.update({ where: { id: fx.products[0].id }, data: { stock: 0, rating: 5 } });
      await tx.product.update({ where: { id: fx.products[1].id }, data: { stockExpiryDate: new Date(Date.now() - 3 * 86_400_000), rating: 4.9 } });
    });
    const rows = await withTenantContext(fx.T, (tx) => findRecommendedProducts(tx, fx.T, "fungal_blight"));
    const ids = (Array.isArray(rows) ? rows : (rows as { products?: { id: string }[] }).products ?? []).map((p: { id: string }) => p.id);
    assert.ok(ids.length >= 1, JSON.stringify(rows).slice(0, 200));
    assert.ok(!ids.includes(fx.products[0].id) && !ids.includes(fx.products[1].id));
    assert.ok(ids.includes(fx.products[2].id) || ids.includes(fx.products[3].id));
  });
});
