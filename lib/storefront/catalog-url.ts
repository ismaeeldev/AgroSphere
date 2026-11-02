// Module 7.3 — the catalog's URL contract (?q=&category=&page=), the single source of truth for
// both the client controls (CatalogClient builds every navigation with it) and the server
// (lib/storefront/catalog.ts parseCatalogQuery reads the same three params). Dependency-free so the
// client bundle can import it. Defaults are omitted (no `page=1`, no empty `q=`) so the canonical,
// unfiltered catalog is always plain `/products`.

export function buildCatalogHref(params: { q: string; category: string | null; page: number }): string {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.category) sp.set("category", params.category);
  if (params.page > 1) sp.set("page", String(params.page));
  const s = sp.toString();
  return s ? `/products?${s}` : "/products";
}
