// Module 7.3 — the catalog's URL contract (?q=&category=&page=), the single source of truth for
// both the client controls (CatalogClient builds every navigation with it) and the server
// (lib/storefront/catalog.ts parseCatalogQuery reads the same three params). Dependency-free so the
// client bundle can import it. Defaults are omitted (no `page=1`, no empty `q=`) so the canonical,
// unfiltered catalog is always plain `/products`.

export const CATALOG_SORTS = ["new", "price_asc", "price_desc", "name"] as const;
export type CatalogSort = (typeof CATALOG_SORTS)[number];

export function buildCatalogHref(params: { q: string; category: string | null; page: number; sort?: CatalogSort; inStock?: boolean; minPrice?: number | null; maxPrice?: number | null }): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.category) sp.set("category", params.category);
  if (params.sort && params.sort !== "new") sp.set("sort", params.sort);
  if (params.inStock) sp.set("stock", "1");
  if (params.minPrice != null) sp.set("min", String(params.minPrice));
  if (params.maxPrice != null) sp.set("max", String(params.maxPrice));
  if (params.page > 1) sp.set("page", String(params.page));
  const s = sp.toString();
  return s ? `/products?${s}` : "/products";
}
