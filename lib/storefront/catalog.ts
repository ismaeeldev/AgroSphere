import { cache } from "react";
import type { Prisma, RegulatoryClass } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { isLowStock } from "@/lib/low-stock";
import { safeImageUrl } from "@/lib/storefront/home-content";
import { VISIBLE_PRODUCT, formatPrice } from "@/lib/storefront/home-catalog";

// Module 7.3 (SRS 4.3.1 / 4.3.2) — the Storefront catalog (/products) and product detail
// (/products/[id]) reads. Builds on Module 7.2's lib/storefront/home-catalog.ts (same
// VISIBLE_PRODUCT definition, same price formatting, same safeImageUrl) rather than a parallel
// helper.
//
// Every read here is:
//  - tenant-isolated TWICE, like every tenant-scoped read in this project: it runs inside
//    withTenantContext (RLS admits only app.tenant_id's rows) AND filters `tenantId` explicitly;
//  - restricted to VISIBLE products (`isActive: true, archivedAt: null`) — an inactive or archived
//    product is unreachable from the catalog, the detail URL, and related products alike;
//  - NOT cached (same reasoning as home-catalog.ts: a product the tenant just archived, or whose
//    stock just changed, must not linger on the storefront for a cache TTL — and the low-stock cue
//    must agree with the Dashboard's live read of the same row).

/** SRS 4.3.1: exactly 8 products per page — a fixed value, never a client-supplied page size. */
export const CATALOG_PAGE_SIZE = 8;
/** SRS 4.3.2 related-products count. */
export const RELATED_PRODUCT_LIMIT = 4;

const MAX_SEARCH_LENGTH = 100;
const MAX_ID_LENGTH = 64;

export type CatalogQuery = { page: number; q: string; categoryId: string | null };

export type CatalogProduct = {
  id: string;
  name: string;
  description: string;
  priceLabel: string;
  image: string | null;
  rating: string | null;
  categoryName: string;
  stock: number;
  /** Farmer-facing scarcity cue: in stock AND at/below the shared low-stock threshold. */
  lowStock: boolean;
  regulatoryClass: RegulatoryClass;
  /** False for a restricted_use product with no usable approved label on file — no purchase CTA (and the add-to-cart action refuses it). */
  purchasable: boolean;
};

export type CatalogCategory = { id: string; name: string };

export type CatalogPage = {
  products: CatalogProduct[];
  categories: CatalogCategory[];
  total: number;
  page: number;
  totalPages: number;
  pageSize: number;
};

export type StorefrontProductDetail = CatalogProduct & {
  categoryId: string;
  images: string[];
  /** Only set for restricted_use products, and only when it is a safe http(s)/root-relative URL. */
  approvedLabelUrl: string | null;
};

function firstParam(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/**
 * URL query string -> catalog query. Tolerant of anything a farmer (or a stale/edited link) can put
 * in the URL: a missing/garbage/negative/fractional `page` is page 1, an over-long `q` is truncated,
 * and an empty `category` means "all".
 */
export function parseCatalogQuery(searchParams: Record<string, string | string[] | undefined>): CatalogQuery {
  const rawPage = firstParam(searchParams.page);
  const pageNum = rawPage && /^\d{1,6}$/.test(rawPage) ? Number(rawPage) : 1;
  const q = (firstParam(searchParams.q) ?? "").trim().slice(0, MAX_SEARCH_LENGTH);
  const rawCategory = (firstParam(searchParams.category) ?? "").trim();
  const categoryId = rawCategory && rawCategory.length <= MAX_ID_LENGTH ? rawCategory : null;
  return { page: pageNum >= 1 ? pageNum : 1, q, categoryId };
}

/** True when a search term or category filter is applied — the two empty states hinge on THIS, not on a count. */
export function isCatalogFilterActive(query: Pick<CatalogQuery, "q" | "categoryId">): boolean {
  return query.q.length > 0 || query.categoryId !== null;
}

/** Escapes LIKE/ILIKE wildcards so a farmer typing "%" or "_" searches for that literal character. */
function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

const CARD_SELECT = {
  id: true,
  name: true,
  description: true,
  price: true,
  currency: true,
  images: true,
  rating: true,
  stock: true,
  lowStockThreshold: true,
  regulatoryClass: true,
  approvedLabelUrl: true,
  category: { select: { name: true } },
} satisfies Prisma.ProductSelect;

type CardRow = Prisma.ProductGetPayload<{ select: typeof CARD_SELECT }>;

function toCatalogProduct(p: CardRow, tenantDefaultLowStock: number): CatalogProduct {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    priceLabel: formatPrice(p.price.toString(), p.currency),
    image: safeImageUrl(p.images[0]),
    rating: p.rating === null ? null : Number(p.rating).toFixed(1),
    categoryName: p.category.name,
    stock: p.stock,
    // Out-of-stock (0) gets its own treatment (no Add to Cart / back-in-stock opt-in), so the
    // scarcity cue is only for products a farmer can still buy.
    lowStock: p.stock > 0 && isLowStock(p.stock, p.lowStockThreshold, tenantDefaultLowStock),
    regulatoryClass: p.regulatoryClass,
    purchasable: p.regulatoryClass !== "restricted_use" || safeImageUrl(p.approvedLabelUrl) !== null,
  };
}

// Same fallback the Dashboard's products API uses (app/api/dashboard/products/route.ts) when the
// tenant row is somehow missing — the schema default for Tenant.defaultLowStockThreshold.
const SCHEMA_DEFAULT_LOW_STOCK = 5;

// Per-request dedupe (React cache()) — the detail page reads it for the product AND its related
// products. Still a live read every request, never a cross-request cache.
const readTenantLowStockDefault = cache(async (tenantId: string): Promise<number> => {
  // Tenant carries no RLS policy (it is the tenancy root) — same direct read chrome-data.ts does.
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { defaultLowStockThreshold: true } });
  return tenant?.defaultLowStockThreshold ?? SCHEMA_DEFAULT_LOW_STOCK;
});

function buildCatalogWhere(tenantId: string, query: CatalogQuery): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = { tenantId, ...VISIBLE_PRODUCT };
  if (query.categoryId) where.categoryId = query.categoryId;
  if (query.q) {
    const term = escapeLike(query.q);
    // Same fields the pre-migration client-side filter matched: name OR description.
    where.OR = [
      { name: { contains: term, mode: "insensitive" } },
      { description: { contains: term, mode: "insensitive" } },
    ];
  }
  return where;
}

/**
 * One page of the tenant's visible catalog — a real, server-side, paginated DB query (count +
 * findMany with skip/take), never a client-side filter over a fully-loaded array. A `page` past the
 * last page is clamped to the last page.
 */
export async function getCatalogPage(tenantId: string, query: CatalogQuery): Promise<CatalogPage> {
  const where = buildCatalogWhere(tenantId, query);
  const tenantDefault = await readTenantLowStockDefault(tenantId);

  return withTenantContext(tenantId, async (tx) => {
    const fetchPage = (page: number) =>
      tx.product.findMany({
        where,
        select: CARD_SELECT,
        // Catalog order = creation order via the timestamp-prefixed cuid PK, the same rule
        // home-catalog.ts documents (Product has no createdAt column). `id` is unique, so the
        // ordering is total and pages never overlap or skip a row.
        orderBy: { id: "asc" },
        skip: (page - 1) * CATALOG_PAGE_SIZE,
        take: CATALOG_PAGE_SIZE,
      });

    const [total, categories, firstTry] = await Promise.all([
      tx.product.count({ where }),
      tx.category.findMany({ where: { tenantId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      fetchPage(query.page),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / CATALOG_PAGE_SIZE));
    const page = Math.min(query.page, totalPages);
    const rows = page === query.page ? firstTry : await fetchPage(page);

    return {
      products: rows.map((p) => toCatalogProduct(p, tenantDefault)),
      categories,
      total,
      page,
      totalPages,
      pageSize: CATALOG_PAGE_SIZE,
    };
  });
}

async function readStorefrontProduct(tenantId: string, productId: string): Promise<StorefrontProductDetail | null> {
  if (!productId || productId.length > MAX_ID_LENGTH) return null;
  const tenantDefault = await readTenantLowStockDefault(tenantId);
  const row = await withTenantContext(tenantId, (tx) =>
    tx.product.findFirst({
      where: { id: productId, tenantId, ...VISIBLE_PRODUCT },
      select: { ...CARD_SELECT, categoryId: true },
    })
  );
  if (!row) return null;
  return {
    ...toCatalogProduct(row, tenantDefault),
    categoryId: row.categoryId,
    images: row.images.map((u) => safeImageUrl(u)).filter((u): u is string => u !== null),
    approvedLabelUrl: row.regulatoryClass === "restricted_use" ? safeImageUrl(row.approvedLabelUrl) : null,
  };
}

/**
 * A single VISIBLE product of this tenant, or null (inactive, archived, another tenant's, or
 * nonexistent — all indistinguishable to the caller, which renders a 404). React cache() dedupes
 * the page + generateMetadata calls within one request.
 */
export const getStorefrontProduct = cache(readStorefrontProduct);

/**
 * SRS 4.3.2 related products: same category, THIS tenant only, never the current product — ONE
 * findMany (a single SQL statement, no per-item loop). Filtering on `categoryId` (the FK), never
 * the category NAME, is what keeps a same-named category in another tenant out of the result, on
 * top of the explicit tenantId filter and RLS.
 */
export async function getRelatedProducts(
  tenantId: string,
  product: Pick<StorefrontProductDetail, "id" | "categoryId">
): Promise<CatalogProduct[]> {
  const tenantDefault = await readTenantLowStockDefault(tenantId);
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.product.findMany({
      where: { tenantId, categoryId: product.categoryId, ...VISIBLE_PRODUCT, id: { not: product.id } },
      select: CARD_SELECT,
      orderBy: { id: "asc" },
      take: RELATED_PRODUCT_LIMIT,
    })
  );
  return rows.map((p) => toCatalogProduct(p, tenantDefault));
}
