import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/storefront/page-config";
import { notFound } from "next/navigation";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getCatalogPage, isCatalogFilterActive, parseCatalogQuery } from "@/lib/storefront/catalog";
import { CatalogClient } from "./CatalogClient";

// Module 7.3 (SRS 4.3.1) — the Storefront catalog. Previously a "use client" page filtering the
// hardcoded data/products.ts array in memory; now a Server Component that runs a real,
// tenant-scoped, paginated query (8/page, fixed) driven entirely by the URL query string
// (?q=&category=&page=), so every result set is shareable, bookmarkable and survives a refresh.
// The grid/search/chip/pagination markup is the original's, relocated into CatalogClient.

// Module 9.6 (SRS 3.10.4): the tenant's SEO overrides win; otherwise the built-in title.
export async function generateMetadata(): Promise<Metadata> {
  return { title: "Products", ...(await buildPageMetadata("products")) };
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

  const query = parseCatalogQuery(await searchParams);
  const catalog = await getCatalogPage(resolved.tenant.tenantId, query);

  return (
    <CatalogClient
      products={catalog.products}
      categories={catalog.categories}
      total={catalog.total}
      page={catalog.page}
      totalPages={catalog.totalPages}
      q={query.q}
      categoryId={query.categoryId}
      filterActive={isCatalogFilterActive(query)}
    />
  );
}
