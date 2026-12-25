// F-2108 (real Neon, THROWAWAY tenant, purged): a CSV "update existing" row that lowers the price audits it, prunes tiers at/above the new price and resolves open low-stock events.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const E = await import("../../lib/product-import/engine");
const C = await import("../../lib/product-import/constants");
const { emptyMapping } = await import("../../lib/product-import/mapping");
const fx = await H.seedTenant("business", [10], [2]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-2108 CSV update side effects", () => {
  it("audits the price change, prunes dead tiers, resolves low stock", async () => {
    const id = fx.products[0].id;
    const p = await withTenantContext(fx.T, async (tx) => {
      const r = await tx.product.update({ where: { id }, data: { sku: "SKU-2108", priceBreaks: [{ minQty: 5, price: 8 }], lowStockThreshold: 5 }, select: { categoryId: true, name: true } });
      await tx.lowStockEvent.create({ data: { tenantId: fx.T, productId: id, stockAtCrossing: 2, threshold: 5, source: "order_confirmed" } });
      return r;
    });
    const job = await withTenantContext(fx.T, (tx) => tx.productImportJob.create({ data: { tenantId: fx.T, createdById: fx.owner, fileName: "x.csv", fileSizeBytes: 1, fileHash: "h", headers: [], totalRows: 1, status: "processing" } }));
    const cols = C.TEMPLATE_COLUMNS as readonly string[];
    const mapping = emptyMapping(); cols.forEach((c, i) => { (mapping as Record<string, number | null>)[c] = i; });
    const catName = (await withTenantContext(fx.T, (tx) => tx.category.findUniqueOrThrow({ where: { id: p.categoryId }, select: { name: true } }))).name;
    const cell = (c: string) => ({ name: p.name, description: "A long enough description for the update row. ".repeat(6), price: "7", currency: "USD", category: catName, stock: "500", sku: "SKU-2108" } as Record<string, string>)[c] ?? "";
    const cells = cols.map(cell);
    const row = await withTenantContext(fx.T, (tx) => tx.productImportRow.create({ data: { jobId: job.id, tenantId: fx.T, rowNumber: 1, cells, rowHash: "r" } }));
    const cats = await withTenantContext(fx.T, (tx) => tx.category.findMany({ where: { tenantId: fx.T }, select: { id: true, name: true } }));
    const env = { tenantId: fx.T, jobId: job.id, mapping, ctx: E.buildRowContext(cats, "USD"), updateExisting: true, updateStock: true, actorId: fx.owner }; // F-2109: this test checks the stock side effects, so the opt-in is on
    assert.equal(await E.processRow({ id: row.id, rowNumber: 1, cells }, env as never, {} as never), "imported");
    const after1 = await withTenantContext(fx.T, (tx) => tx.product.findUniqueOrThrow({ where: { id }, select: { price: true, priceBreaks: true } }));
    assert.equal(Number(after1.price), 7);
    assert.equal(after1.priceBreaks, null, "the 8.00 tier is above the new 7.00 price and is dropped");
    const audit = await withTenantContext(fx.T, (tx) => tx.auditLog.findMany({ where: { tenantId: fx.T, targetId: id, action: "product_price_changed" as never } }));
    assert.equal(audit.length, 1);
    assert.equal(audit[0].actorUserId, fx.owner);
    const open = await withTenantContext(fx.T, (tx) => tx.lowStockEvent.count({ where: { tenantId: fx.T, productId: id, resolvedAt: null } }));
    assert.equal(open, 0);
  });
});
