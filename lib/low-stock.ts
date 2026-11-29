// The ONE low-stock rule (SRS 3.3.1b), shared by the Dashboard's staff-facing inline flag
// (components/dashboard/products/ProductsListClient.tsx, Module 6.4) and the Storefront's
// farmer-facing "Only {N} left" cue (Module 7.3). Both surfaces import THIS function rather than
// each re-typing the expression, so the two can never drift apart for the same product.
//
// Pure and dependency-free on purpose: it runs in a client component (Dashboard) and on the
// server (Storefront), always against LIVE values — neither surface caches the product row.

/** `lowStockThreshold ?? tenant.defaultLowStockThreshold` — the per-product override, else the tenant default. */
export function resolveLowStockThreshold(productThreshold: number | null | undefined, tenantDefault: number): number {
  return productThreshold ?? tenantDefault;
}

/** `stock <= (lowStockThreshold ?? tenant.defaultLowStockThreshold)` — the Dashboard's inline-flag condition. */
export function isLowStock(stock: number, productThreshold: number | null | undefined, tenantDefault: number): boolean {
  return stock <= resolveLowStockThreshold(productThreshold, tenantDefault);
}

export type StockFilter = "in_stock" | "low_stock" | "out_of_stock";

/**
 * The ONE stock-filter predicate shared by the Products list (`?stock=`) and the CSV export, so the export of a filtered view equals what
 * is on screen (audit C-001). `low_stock` follows the SRS rule `stock <= threshold` for LIVE (active, not archived) products, which
 * includes stock 0; `out_of_stock` is stock 0 of any status; `in_stock` is neither out nor low.
 */
export function matchesStockFilter(
  p: { stock: number; lowStockThreshold: number | null | undefined; isActive: boolean; archivedAt: Date | string | null | undefined },
  filter: StockFilter,
  tenantDefault: number,
): boolean {
  const isOut = p.stock === 0;
  const isLow = p.stock > 0 && isLowStock(p.stock, p.lowStockThreshold, tenantDefault);
  if (filter === "out_of_stock") return isOut;
  if (filter === "low_stock") return !p.archivedAt && p.isActive && isLowStock(p.stock, p.lowStockThreshold, tenantDefault);
  return !isOut && !isLow;
}
