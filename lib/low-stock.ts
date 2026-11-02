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
