// F-3622: the stock-change preview reports current vs sheet stock without writing anything (real Neon, throwaway tenant).
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const C = await import("../../lib/product-import/constants");
const { emptyMapping } = await import("../../lib/product-import/mapping");
const { buildStockPreview, diffStock } = await import("../../lib/product-import/stock-preview");
const fx = await H.seedTenant("business", [10, 12], [50, 30]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-3622 stock preview", () => {
  it("pure diff skips equal stock and unknown SKUs", () => {
    const ex = new Map([["a", { name: "A", stock: 5 }], ["b", { name: "B", stock: 7 }]]);
    const d = diffStock([{ rowNumber: 1, sku: "A", sheetStock: 9 }, { rowNumber: 2, sku: "b", sheetStock: 7 }, { rowNumber: 3, sku: "zz", sheetStock: 1 }], ex);
    assert.deepEqual(d.map((x) => [x.sku, x.current, x.sheet, x.delta]), [["A", 5, 9, 4]]);
  });
  it("DB: reports 50 -> 20, ignores the unchanged row and writes nothing", async () => {
    const names: string[] = [];
    for (const [i, sku] of ["SKU-PV-1", "SKU-PV-2"].entries()) {
      const p = await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[i].id }, data: { sku }, select: { name: true } }));
      names.push(p.name);
    }
    const cat = await withTenantContext(fx.T, (tx) => tx.category.findUniqueOrThrow({ where: { id: fx.cat }, select: { name: true } }));
    const job = await withTenantContext(fx.T, (tx) => tx.productImportJob.create({ data: { tenantId: fx.T, fileName: "x.csv", fileSizeBytes: 1, fileHash: "h", headers: [], totalRows: 2, status: "uploaded" } }));
    const cols = C.TEMPLATE_COLUMNS as readonly string[];
    const mapping = emptyMapping(); cols.forEach((c, i) => { (mapping as Record<string, number | null>)[c] = i; });
    const mk = (name: string, sku: string, stock: string) => cols.map((c) => ({ name, description: "A long enough description for the update row. ".repeat(6), price: "10", currency: "USD", category: cat.name, stock, sku } as Record<string, string>)[c] ?? "");
    await withTenantContext(fx.T, async (tx) => {
      await tx.productImportRow.create({ data: { jobId: job.id, tenantId: fx.T, rowNumber: 1, cells: mk(names[0], "SKU-PV-1", "20"), rowHash: "r1" } });
      await tx.productImportRow.create({ data: { jobId: job.id, tenantId: fx.T, rowNumber: 2, cells: mk(names[1], "SKU-PV-2", "30"), rowHash: "r2" } });
    });
    const r = await buildStockPreview(fx.T, job.id, mapping);
    assert.deepEqual(r.changes.map((c) => [c.sku, c.current, c.sheet, c.delta]), [["SKU-PV-1", 50, 20, -30]]);
    assert.equal(r.unchanged, 1);
    const after1 = await withTenantContext(fx.T, (tx) => tx.product.findUniqueOrThrow({ where: { id: fx.products[0].id }, select: { stock: true } }));
    assert.equal(after1.stock, 50);
    assert.equal(await withTenantContext(fx.T, (tx) => tx.stockMovement.count({ where: { productId: fx.products[0].id } })), 0);
  });
});
