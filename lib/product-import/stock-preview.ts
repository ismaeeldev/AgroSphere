// F-3622: before an "update existing by SKU" import is applied, show which products' stock would change (current -> sheet).
// Read-only: nothing is written. Uses the same row parsing as the real import so the preview matches what will be applied.
import * as db from "./db";
import { extractRecord, type ColumnMapping } from "./mapping";
import { buildRowContext } from "./engine";
import { prepareRow } from "./row-validate";

export interface StockChange {
  rowNumber: number;
  sku: string;
  name: string;
  current: number;
  sheet: number;
  delta: number;
}

/** Pure: which rows change stock. `existing` is keyed by lower-cased trimmed SKU. */
export function diffStock(
  rows: { rowNumber: number; sku: string; sheetStock: number }[],
  existing: Map<string, { name: string; stock: number }>
): StockChange[] {
  const out: StockChange[] = [];
  for (const r of rows) {
    const e = existing.get(r.sku.trim().toLowerCase());
    if (!e || e.stock === r.sheetStock) continue;
    out.push({ rowNumber: r.rowNumber, sku: r.sku.trim(), name: e.name, current: e.stock, sheet: r.sheetStock, delta: r.sheetStock - e.stock });
  }
  return out;
}

export async function buildStockPreview(tenantId: string, jobId: string, mapping: ColumnMapping): Promise<{ changes: StockChange[]; unchanged: number; totalMatched: number }> {
  const [categories, currency] = await Promise.all([db.categoriesForTenant(tenantId), db.tenantCurrency(tenantId)]);
  const ctx = buildRowContext(categories, currency);
  const rows = await db.tenantTx(tenantId, (tx) => tx.productImportRow.findMany({ where: { jobId, tenantId, status: "pending" }, orderBy: { rowNumber: "asc" }, select: { rowNumber: true, cells: true } }));
  const parsed: { rowNumber: number; sku: string; sheetStock: number }[] = [];
  for (const r of rows) {
    try {
      const rec = extractRecord(r.cells as string[], mapping);
      if (rec.sku.trim() === "") continue;
      const patched = { ...rec, imageUrls: rec.imageUrls.trim() === "" ? "https://placeholder.invalid/keep.png" : rec.imageUrls, labelDocumentUrl: rec.labelDocumentUrl.trim() === "" ? "https://placeholder.invalid/keep.pdf" : rec.labelDocumentUrl };
      const p = prepareRow(patched, ctx);
      parsed.push({ rowNumber: r.rowNumber, sku: rec.sku, sheetStock: p.draft.stock });
    } catch {
      // an invalid row is reported by the import itself, it has no stock change to preview
    }
  }
  const skus = [...new Set(parsed.map((p) => p.sku.trim().toLowerCase()))];
  const existing = new Map<string, { name: string; stock: number }>();
  if (skus.length > 0) {
    const found = await db.tenantTx(tenantId, (tx) =>
      tx.$queryRaw<{ sku: string; name: string; stock: number }[]>`SELECT lower(btrim("sku")) AS sku, "name", "stock" FROM "Product" WHERE "tenantId" = ${tenantId} AND lower(btrim("sku")) = ANY(${skus}::text[])`
    );
    for (const f of found) existing.set(f.sku, { name: f.name, stock: f.stock });
  }
  const changes = diffStock(parsed, existing);
  const totalMatched = parsed.filter((p) => existing.has(p.sku.trim().toLowerCase())).length;
  return { changes, unchanged: totalMatched - changes.length, totalMatched };
}
