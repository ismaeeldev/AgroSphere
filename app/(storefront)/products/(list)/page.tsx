import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/storefront/page-config";
import { notFound, permanentRedirect } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getCatalogPage, isCatalogFilterActive, outOfRangeRedirect, parseCatalogQuery } from "@/lib/storefront/catalog";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getWishlistedIds } from "@/lib/wishlist";
import { listStorefrontBundles } from "@/lib/bundles/server";
import { CatalogClient } from "./CatalogClient";
import { TemplateShell } from "@/components/storefront/edit/TemplateShell";
import { isEditModeFor } from "@/lib/cms/edit-mode";
import { buildSectionEdit } from "@/lib/cms/edit-attrs";
import { getPageCopy } from "@/lib/storefront/page-copy";

// Module 7.3 (SRS 4.3.1) — the Storefront catalog. Previously a "use client" page filtering the
// hardcoded data/products.ts array in memory; now a Server Component that runs a real,
// tenant-scoped, paginated query (8/page, fixed) driven entirely by the URL query string
// (?q=&category=&page=), so every result set is shareable, bookmarkable and survives a refresh.
// The grid/search/chip/pagination markup is the original's, relocated into CatalogClient.

// Module 9.6 (SRS 3.10.4): the tenant's SEO overrides win; otherwise the built-in title.
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const query = parseCatalogQuery(await searchParams);
  // F-2159: a non-default sort is another view of the same list; keep it out of the index like a filter.
  const filtered = isCatalogFilterActive(query) || query.sort !== "new";
  return {
    title: "Products",
    // Search/filter result sets are thin duplicates of the base catalog: keep them out of the index.
    // Each pagination page is its own (self-canonical) document, so only page 1 gets the base canonical.
    ...(filtered ? { robots: { index: false, follow: true } } : query.page === 1 ? { alternates: { canonical: "/products" } } : {}),
    ...(await buildPageMetadata("products")),
  };
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Re-resolve the tenant here rather than trusting the layout (App Router renders layout and page
  // independently — see app/(storefront)/page.tsx). React cache() makes it the same lookup.
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind === "not_found") notFound();
  if (resolved.kind !== "active") return null;

  const rawParams = await searchParams;
  const query = parseCatalogQuery(rawParams);
  // SF1 perf: the catalog query, the session and the bundle count are independent: run them together.
  // Flow audit 16.2: /bundles had no inbound link anywhere; the catalog is where a farmer looks, so surface it here (Standard+ with at least one live bundle).
  const [catalog, customer, bundleCount] = await Promise.all([
    getCatalogPage(resolved.tenant.tenantId, query),
    getStorefrontCustomer(resolved.tenant.tenantId),
    resolved.tenant.plan === "startup" ? Promise.resolve(0) : listStorefrontBundles(resolved.tenant.tenantId).then((b) => b.length).catch(() => 0),
  ]);

  // F-2159: an out-of-range page moves permanently to the last page.
  const moved = outOfRangeRedirect(rawParams, query.page, catalog.page);
  if (moved) permanentRedirect(moved);

  // Module 12.5: initial heart state for the whole page in ONE tenant+customer-scoped query (guest = none saved).
  const savedIds = customer ? await getWishlistedIds(resolved.tenant.tenantId, customer.id, catalog.products.map((p) => p.id)) : [];

  const editMode = await isEditModeFor(resolved.tenant.tenantId); // 17.10 10.3a: false for every visitor
  const hdr = (await getPageCopy("products"))["page-header"];
  const eHdr = editMode ? buildSectionEdit("products", "page-header") : undefined;

  return (
    <TemplateShell pageKey="products" tenantId={resolved.tenant.tenantId} editMode={editMode} regionId="product-grid" regionLabel="Product grid, filters, sort, pagination, search (live)">
    <CatalogClient
      header={{ headline: hdr?.headline, subheadline: hdr?.subheadline, blockAttrs: eHdr?.block, titleAttrs: eHdr?.fields.headline, introAttrs: eHdr?.fields.subheadline }}
      bundleCount={bundleCount}
      savedIds={savedIds}
      products={catalog.products}
      categories={catalog.categories}
      total={catalog.total}
      page={catalog.page}
      totalPages={catalog.totalPages}
      q={query.q}
      categoryId={query.categoryId}
      sort={query.sort}
      minPrice={query.minPrice}
      maxPrice={query.maxPrice}
      facets={catalog.facets}
      fuzzy={catalog.fuzzy}
      inStock={query.inStock}
      filterActive={isCatalogFilterActive(query)}
    />
    </TemplateShell>
  );
}
