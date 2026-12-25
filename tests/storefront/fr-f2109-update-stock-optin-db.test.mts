// F-2109 (real Neon, THROWAWAY tenant, purged): a CSV "update existing" row keeps the live stock unless the store opted in to stock updates.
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

async function runUpdate(sheetStock: string, extra: Record<string, unknown>) {
  const p = await withTenantContext(fx.T, (tx) => tx.product.findUniqueOrThrow({ where: { id: fx.products[0].id }, select: { name: true, categoryId: true } }));
  const job = await withTenantContext(fx.T, (tx) => tx.productImportJob.create({ data: { tenantId: fx.T, fileName: "x.csv", fileSizeBytes: 1, fileHash: `h-${Math.random()}`, headers: [], totalRows: 1, status: "uploaded" } })); // "uploaded": only one active (queued/processing) job per tenant is allowed
  const cols = C.TEMPLATE_COLUMNS as readonly string[];
  const mapping = emptyMapping(); cols.forEach((c, i) => { (mapping as Record<string, number | null>)[c] = i; });
  const catName = (await withTenantContext(fx.T, (tx) => tx.category.findUniqueOrThrow({ where: { id: p.categoryId }, select: { name: true } }))).name;
  const values: Record<string, string> = { name: p.name, description: "A long enough description for the update row. ".repeat(6), price: "10", currency: "USD", category: catName, stock: sheetStock, sku: "SKU-F2109" };
  const cells = cols.map((c) => values[c] ?? "");
  const row = await withTenantContext(fx.T, (tx) => tx.productImportRow.create({ data: { jobId: job.id, tenantId: fx.T, rowNumber: 1, cells, rowHash: "r" } }));
  const cats = await withTenantContext(fx.T, (tx) => tx.category.findMany({ where: { tenantId: fx.T }, select: { id: true, name: true } }));
  const env = { tenantId: fx.T, jobId: job.id, mapping, ctx: E.buildRowContext(cats, "USD"), updateExisting: true, ...extra };
  return E.processRow({ id: row.id, rowNumber: 1, cells }, env as never, {} as never);
}

describe("F-2109 CSV update keeps live stock unless opted in", () => {
  it("setup: the product has a SKU so the update matches it", async () => {
    await withTenantContext(fx.T, (tx) => tx.product.update({ where: { id: fx.products[0].id }, data: { sku: "SKU-F2109", stock: 10 } }));
  });
  it("without the stock opt-in, the sheet's 40 does not overwrite the live 10", async () => {
    assert.equal(await runUpdate("40", {}), "imported");
    const p = await withTenantContext(fx.T, (tx) => tx.product.findUniqueOrThrow({ where: { id: fx.products[0].id }, select: { stock: true, price: true } }));
    assert.equal(p.stock, 10, "live stock kept");
    assert.equal(Number(p.price), 10, "the other fields still update");
    const moves = await withTenantContext(fx.T, (tx) => tx.stockMovement.count({ where: { productId: fx.products[0].id, note: { contains: "CSV import" } } }));
    assert.equal(moves, 0, "no stock movement written");
  });
  it("with the stock opt-in, the sheet's 40 is written and recorded", async () => {
    assert.equal(await runUpdate("40", { updateStock: true }), "imported");
    const p = await withTenantContext(fx.T, (tx) => tx.product.findUniqueOrThrow({ where: { id: fx.products[0].id }, select: { stock: true } }));
    assert.equal(p.stock, 40);
  });
});
