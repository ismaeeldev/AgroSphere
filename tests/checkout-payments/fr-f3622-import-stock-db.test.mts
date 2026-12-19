// F-3622 (real Neon, THROWAWAY tenant, purged): a CSV "update existing" row that sets stock locks the row, bumps stockVersion and writes a ledger row with the old value.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const H = await import("../helpers/audit-a.mts");
const E = await import("../../lib/product-import/engine");
const C = await import("../../lib/product-import/constants");
const { emptyMapping } = await import("../../lib/product-import/mapping");
const fx = await H.seedTenant("business", [10], [50]);
after(async () => { await H.purgeAll(fx.T); await prisma.$disconnect(); });
describe("F-3622 CSV update sets stock through the ledger", () => {
  it("stock set from 50 to 20 is recorded with the old value and a new stockVersion", async () => {
    const p = await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { sku: "SKU-IMP-1" }, select: { stockVersion: true, categoryId: true, description: true, name: true } }));
    const job = await withTenantContext(fx.T, (tx) => tx.productImportJob.create({ data: { tenantId: fx.T, fileName: "x.csv", fileSizeBytes: 1, fileHash: "h", headers: [], totalRows: 1, status: "processing" } }));
    const cols = C.TEMPLATE_COLUMNS as readonly string[];
    const mapping = emptyMapping(); cols.forEach((c, i) => { (mapping as Record<string, number | null>)[c] = i; });
    const cell = (c: string) => ({ name: p.name, description: "A long enough description for the update row. ".repeat(6), price: "10", currency: "USD", category: "", stock: "20", sku: "SKU-IMP-1" } as Record<string, string>)[c] ?? "";
    const cells = cols.map(cell);
    const catName = (await withTenantContext(fx.T, (tx) => tx.category.findUniqueOrThrow({ where: { id: p.categoryId }, select: { name: true } }))).name;
    cells[cols.indexOf("category")] = catName;
    const row = await withTenantContext(fx.T, (tx) => tx.productImportRow.create({ data: { jobId: job.id, tenantId: fx.T, rowNumber: 1, cells, rowHash: "r" } }));
    const cats = await withTenantContext(fx.T, (tx) => tx.category.findMany({ where: { tenantId: fx.T }, select: { id: true, name: true } }));
    const env = { tenantId: fx.T, jobId: job.id, mapping, ctx: E.buildRowContext(cats, "USD"), updateExisting: true, updateStock: true }; // F-2109: stock is overwritten only with the explicit opt-in
    const res = await E.processRow({ id: row.id, rowNumber: 1, cells }, env as never, {} as never);
    assert.equal(res, "imported");
    const after1 = await withTenantContext(fx.T, (tx) => tx.product.findUniqueOrThrow({ where: { id: fx.products[0].id }, select: { stock: true, stockVersion: true } }));
    assert.equal(after1.stock, 20);
    assert.equal(after1.stockVersion, p.stockVersion + 1);
    const m = await withTenantContext(fx.T, (tx) => tx.stockMovement.findMany({ where: { productId: fx.products[0].id } }));
    assert.deepEqual(m.map((x) => [x.reason, x.delta, x.balanceAfter, x.note]), [["count", -30, 20, "CSV import set stock from 50 to 20"]]);
  });
});
