import { cache } from "react";
import { Prisma, type RegulatoryClass } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { isLowStock } from "@/lib/low-stock";
import { safeImageUrl } from "@/lib/storefront/home-content";
import { CATALOG_SORTS, type CatalogSort } from "@/lib/storefront/catalog-url";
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

export type CatalogQuery = { page: number; q: string; categoryId: string | null; sort: CatalogSort; inStock: boolean; minPrice: number | null; maxPrice: number | null };

export type CatalogProduct = {
  id: string;
  name: string;
  description: string;
  priceLabel: string;
  image: string | null;
  /** Live average of the visible (verified-purchase) reviews; null when there are none. Never the seeded/manual Product.rating on its own. */
  rating: string | null;
  /** Visible reviews behind that rating (0 = no rating is shown anywhere). */
  reviewCount: number;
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
  /** Faceted counts: products per category given every OTHER active filter, plus in-stock count and the visible price span. */
  facets: { categoryCounts: Record<string, number>; inStockCount: number; priceMin: number | null; priceMax: number | null };
  /** True when the exact search found nothing and these are close (typo-tolerant) matches. */
  fuzzy: boolean;
};

export type StorefrontProductDetail = CatalogProduct & {
  categoryId: string;
  /** Plain decimal string + ISO code + SKU for structured data (schema.org Offer); the display label stays priceLabel. */
  priceValue: string;
  currency: string;
  sku: string | null;
  images: string[];
  /** The product label / document the tenant uploaded, when it is a safe http(s)/root-relative URL. Required for restricted_use, optional otherwise. */
  approvedLabelUrl: string | null;
  /** Buying needs a licensed applicator credential (shown as a regulatory notice). */
  requiresApplicatorCredential: boolean;
};

function firstParam(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** F-2160: accepts a pasted "1,500" / "12,50" / "1 500" and rounds extra decimals to 2; anything else (exponent, text) stays invalid. */
export function normalisePriceInput(raw: string | undefined): string | null {
  if (!raw) return null;
  let t = raw.trim().replace(/\s+/g, "");
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(",", ".");
  if (!/^\d*\.?\d+$/.test(t)) return null;
  const n = Math.round(Number(t) * 100) / 100;
  return Number.isFinite(n) ? String(n) : null;
}

/**
 * URL query string -> catalog query. Tolerant of anything a farmer (or a stale/edited link) can put
 * in the URL: a missing/garbage/negative/fractional `page` is page 1, an over-long `q` is truncated,
 * and an empty `category` means "all".
 */
export function parseCatalogQuery(searchParams: Record<string, string | string[] | undefined>): CatalogQuery {
  const rawPage = firstParam(searchParams.page);
  const pageNum = rawPage && /^\d{1,6}$/.test(rawPage) ? Number(rawPage) : 1;
  // Control characters (a NUL byte makes Postgres reject the query: `?q=a%00b` was a 500) are dropped; a
  // truncation must not leave half a surrogate pair at the end.
  const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, "");
  const q = clean(firstParam(searchParams.q) ?? "").trim().slice(0, MAX_SEARCH_LENGTH).replace(/[\ud800-\udbff]$/, "");
  const rawCategory = clean(firstParam(searchParams.category) ?? "").trim();
  const categoryId = rawCategory && rawCategory.length <= MAX_ID_LENGTH ? rawCategory : null;
  const rawSort = firstParam(searchParams.sort);
  const sort = (CATALOG_SORTS as readonly string[]).includes(rawSort ?? "") ? (rawSort as CatalogSort) : "new";
  const price = (v: string | string[] | undefined): number | null => {
    const raw = normalisePriceInput(firstParam(v));
    if (!raw || !/^\d{1,9}(\.\d{1,2})?$/.test(raw)) return null;
    return Number(raw);
  };
  let minPrice = price(searchParams.min);
  let maxPrice = price(searchParams.max);
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) [minPrice, maxPrice] = [maxPrice, minPrice];
  return { page: pageNum >= 1 ? pageNum : 1, q, categoryId, sort, inStock: firstParam(searchParams.stock) === "1", minPrice, maxPrice };
}

/** True when a search term or category filter is applied — the two empty states hinge on THIS, not on a count. */
export function isCatalogFilterActive(query: Pick<CatalogQuery, "q" | "categoryId"> & { inStock?: boolean; minPrice?: number | null; maxPrice?: number | null }): boolean {
  return query.q.length > 0 || query.categoryId !== null || query.inStock === true || (query.minPrice ?? null) !== null || (query.maxPrice ?? null) !== null;
}

/**
 * F-2159: a page number past the last page is permanently redirected to the last page (same filters and sort), so one document is indexed per page.
 * Returns the target path, or null when the requested page is in range.
 */
export function outOfRangeRedirect(params: Record<string, string | string[] | undefined>, requestedPage: number, actualPage: number): string | null {
  if (requestedPage <= actualPage) return null;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    const val = Array.isArray(v) ? v[0] : v;
    if (k !== "page" && val !== undefined) sp.set(k, val);
  }
  if (actualPage > 1) sp.set("page", String(actualPage));
  const qs = sp.toString();
  return `/products${qs ? `?${qs}` : ""}`;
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
  _count: { select: { reviews: { where: { hiddenAt: null } } } },
} satisfies Prisma.ProductSelect;

type CardRow = Prisma.ProductGetPayload<{ select: typeof CARD_SELECT }>;

/** HONESTY: a star rating is shown only when real visible reviews back it (seeded/stale Product.rating values are never displayed). */
export function liveRating(stored: { toString(): string } | null, reviewCount: number): string | null {
  return stored === null || reviewCount <= 0 ? null : Number(stored.toString()).toFixed(1);
}

/** Search terms: whitespace-separated, each must match (name, description, SKU or category), so "oil neem" finds "Neem Oil". */
const STOP_WORDS = new Set(["a", "an", "and", "for", "in", "is", "my", "of", "on", "or", "the", "to", "with"]);
export function searchTerms(q: string): string[] {
  const all = q.split(/\s+/).filter(Boolean);
  // F-2151: filler words ("neem for aphids") are dropped so they cannot make an exact search fail; a query of only filler words keeps them.
  const meaningful = all.filter((w) => !STOP_WORDS.has(w.toLowerCase()));
  return (meaningful.length > 0 ? meaningful : all).slice(0, 6);
}

function toCatalogProduct(p: CardRow, tenantDefaultLowStock: number): CatalogProduct {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    priceLabel: formatPrice(p.price.toString(), p.currency),
    image: safeImageUrl(p.images[0]),
    rating: liveRating(p.rating, p._count.reviews),
    reviewCount: p._count.reviews,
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

/** Every sort ends in the unique `id` so pages never overlap or skip a row. "new" keeps the existing id order. */
export function catalogOrderBy(sort: CatalogSort): Prisma.ProductOrderByWithRelationInput[] {
  switch (sort) {
    case "price_asc": return [{ price: "asc" }, { id: "asc" }];
    case "price_desc": return [{ price: "desc" }, { id: "asc" }];
    case "name": return [{ name: "asc" }, { id: "asc" }];
    default: return [{ id: "desc" }]; // F-2156: "Newest" first (cuid ids are creation-ordered); id is unique so pages stay total
  }
}

/** F-2182: a restricted-use product is listed only with its approved label on file (it cannot be sold without one). Shared by the catalog and the sitemap. */
export const LISTING_LABEL_RULE: Prisma.ProductWhereInput = { OR: [{ regulatoryClass: { not: "restricted_use" } }, { approvedLabelUrl: { not: null } }] };

function buildCatalogWhere(tenantId: string, query: CatalogQuery, omitCategory = false): Prisma.ProductWhereInput {
  const where: Prisma.ProductWhereInput = { tenantId, ...VISIBLE_PRODUCT, AND: [LISTING_LABEL_RULE] };
  if (query.categoryId && !omitCategory) where.categoryId = query.categoryId;
  // F-2158: "in stock" means buyable (the label rule above already applies to every listing).
  if (query.inStock) where.stock = { gt: 0 };
  if (query.minPrice !== null || query.maxPrice !== null) where.price = { ...(query.minPrice !== null ? { gte: query.minPrice } : {}), ...(query.maxPrice !== null ? { lte: query.maxPrice } : {}) };
  if (query.q) {
    where.AND = [...(Array.isArray(where.AND) ? where.AND : []), ...searchTerms(query.q).map((t): Prisma.ProductWhereInput => {
      const term = escapeLike(t);
      return { OR: [
        { name: { contains: term, mode: "insensitive" } },
        { description: { contains: term, mode: "insensitive" } },
        { sku: { contains: term, mode: "insensitive" } },
        { category: { name: { contains: term, mode: "insensitive" } } },
      ] };
    })];
  }
  return where;
}

/** Trigram set of a lowercased, alphanumeric-only string (padded like pg_trgm). */
function trigrams(s: string): Set<string> {
  const t = `  ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  const out = new Set<string>();
  for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3));
  return out;
}

/** pg_trgm-style similarity in [0,1]. Computed in the app: a trigram GIN index is unusable under RLS (ILIKE is not leakproof), so the DB cannot do this faster. */
export function trigramSimilarity(a: string, b: string): number {
  const x = trigrams(a);
  const y = trigrams(b);
  if (x.size === 0 || y.size === 0) return 0;
  let shared = 0;
  for (const g of x) if (y.has(g)) shared++;
  return shared / (x.size + y.size - shared);
}

/** Best word-level or whole-name similarity of the query against a product name. */
export function fuzzyScore(q: string, name: string): number {
  const words = name.split(/\s+/);
  return Math.max(trigramSimilarity(q, name), ...words.map((w) => trigramSimilarity(q, w)));
}

const FUZZY_POOL = 400; // bounded candidate read (tenant-scoped, visible, RLS) for the typo-tolerant fallback
const FUZZY_THRESHOLD = 0.3;

/**
 * One page of the tenant's visible catalog — a real, server-side, paginated DB query (count +
 * findMany with skip/take), never a client-side filter over a fully-loaded array. A `page` past the
 * last page is clamped to the last page.
 */
export async function getCatalogPage(tenantId: string, query: CatalogQuery): Promise<CatalogPage> {
  const where = buildCatalogWhere(tenantId, query);
  // SF1 perf: start the (React-cache()d) tenant default read together with the transaction instead of before it.
  const tenantDefaultPromise = readTenantLowStockDefault(tenantId);

  return withTenantContext(tenantId, async (tx) => {
    const tenantDefault = await tenantDefaultPromise;
    const fetchPage = (page: number) =>
      tx.product.findMany({
        where,
        select: CARD_SELECT,
        // Catalog order = creation order via the timestamp-prefixed cuid PK, the same rule
        // home-catalog.ts documents (Product has no createdAt column). `id` is unique, so the
        // ordering is total and pages never overlap or skip a row.
        orderBy: catalogOrderBy(query.sort),
        skip: (page - 1) * CATALOG_PAGE_SIZE,
        take: CATALOG_PAGE_SIZE,
      });

    // SF1 perf: queries inside one interactive transaction run strictly one after another, each a Neon round trip (about 300 ms
    // each). The page rows plus ONE grouped facet statement replace the previous six queries (count, category list, groupBy,
    // in-stock count, price span). Tenant isolation is unchanged: RLS (withTenantContext) AND explicit "tenantId" predicates.
    const matchConds: Prisma.Sql[] = [];
    if (query.q) {
      for (const t of searchTerms(query.q)) {
        const like = `%${escapeLike(t)}%`;
        matchConds.push(Prisma.sql`(p.name ILIKE ${like} OR p.description ILIKE ${like} OR p.sku ILIKE ${like} OR c.name ILIKE ${like})`);
      }
    }
    if (query.minPrice !== null) matchConds.push(Prisma.sql`p.price >= ${query.minPrice}::numeric`);
    if (query.maxPrice !== null) matchConds.push(Prisma.sql`p.price <= ${query.maxPrice}::numeric`);
    if (query.inStock) matchConds.push(Prisma.sql`(p.stock > 0 AND (p."regulatoryClass"::text <> 'restricted_use' OR p."approvedLabelUrl" IS NOT NULL))`);
    const match = matchConds.length ? Prisma.join(matchConds, " AND ") : Prisma.sql`TRUE`;
    const [firstTry, groups] = await Promise.all([
      fetchPage(query.page),
      // One row per shoppable category (a category with no visible product never gets a chip: an empty chip would be a dead end).
      tx.$queryRaw<{ id: string; name: string; matching: number; matchingInStock: number; minPrice: number; maxPrice: number }[]>(Prisma.sql`
        SELECT c.id AS "id", c.name AS "name",
               (COUNT(*) FILTER (WHERE ${match}))::int AS "matching",
               (COUNT(*) FILTER (WHERE ${match} AND p.stock > 0 AND (p."regulatoryClass"::text <> 'restricted_use' OR p."approvedLabelUrl" IS NOT NULL)))::int AS "matchingInStock",
               MIN(p.price)::float8 AS "minPrice", MAX(p.price)::float8 AS "maxPrice"
        FROM "Category" c
        JOIN "Product" p ON p."categoryId" = c.id
        WHERE c."tenantId" = ${tenantId} AND p."tenantId" = ${tenantId} AND p."isActive" = true AND p."archivedAt" IS NULL
        GROUP BY c.id, c.name
        ORDER BY c.name ASC`),
    ]);
    const categories = groups.map((g) => ({ id: g.id, name: g.name }));
    const scoped = query.categoryId ? groups.filter((g) => g.id === query.categoryId) : groups;
    const total = scoped.reduce((n, g) => n + g.matching, 0);
    const facets = {
      categoryCounts: Object.fromEntries(groups.map((g) => [g.id, g.matching])),
      inStockCount: scoped.reduce((n, g) => n + g.matchingInStock, 0),
      priceMin: groups.length ? Math.floor(Math.min(...groups.map((g) => g.minPrice))) : null,
      priceMax: groups.length ? Math.ceil(Math.max(...groups.map((g) => g.maxPrice))) : null,
    };

    // Typo tolerance: exact search found nothing -> rank a bounded pool of this tenant's visible products by trigram similarity.
    if (total === 0 && query.q.length >= 3) {
      const pool = await tx.product.findMany({ where: buildCatalogWhere(tenantId, { ...query, q: "" }), select: CARD_SELECT, orderBy: { id: "asc" }, take: FUZZY_POOL });
      const ranked = pool
        .map((p) => ({ p, score: fuzzyScore(query.q, p.name) }))
        .filter((r) => r.score >= FUZZY_THRESHOLD)
        .sort((a, b) => b.score - a.score || (a.p.id < b.p.id ? -1 : 1));
      if (ranked.length > 0) {
        const fTotal = ranked.length;
        const fPages = Math.max(1, Math.ceil(fTotal / CATALOG_PAGE_SIZE));
        const fPage = Math.min(query.page, fPages);
        const slice = ranked.slice((fPage - 1) * CATALOG_PAGE_SIZE, fPage * CATALOG_PAGE_SIZE).map((r) => toCatalogProduct(r.p, tenantDefault));
        return { products: slice, categories, total: fTotal, page: fPage, totalPages: fPages, pageSize: CATALOG_PAGE_SIZE, facets, fuzzy: true };
      }
    }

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
      facets,
      fuzzy: false,
    };
  });
}

async function readStorefrontProduct(tenantId: string, productId: string): Promise<StorefrontProductDetail | null> {
  if (!productId || productId.length > MAX_ID_LENGTH) return null;
  // SF1 perf: the tenant's low-stock default and the product row are independent reads: run them together.
  const [tenantDefault, row] = await Promise.all([
    readTenantLowStockDefault(tenantId),
    withTenantContext(tenantId, (tx) =>
      tx.product.findFirst({
        where: { id: productId, tenantId, ...VISIBLE_PRODUCT },
        select: { ...CARD_SELECT, categoryId: true, sku: true, requiresApplicatorCredential: true },
      })
    ),
  ]);
  if (!row) return null;
  return {
    ...toCatalogProduct(row, tenantDefault),
    categoryId: row.categoryId,
    priceValue: row.price.toString(),
    currency: row.currency,
    sku: row.sku,
    images: row.images.map((u) => safeImageUrl(u)).filter((u): u is string => u !== null),
    approvedLabelUrl: safeImageUrl(row.approvedLabelUrl),
    requiresApplicatorCredential: row.requiresApplicatorCredential,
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
      // F-2163: the newest products of the category first (cuid ids are creation-ordered, as the "Newest" sort relies on). Was id asc: the 12 oldest only.
      orderBy: { id: "desc" },
      take: RELATED_PRODUCT_LIMIT * 3,
    })
  );
  return pickRelated(rows, RELATED_PRODUCT_LIMIT).map((p) => toCatalogProduct(p, tenantDefault));
}

/** In-stock products first (a related row of sold-out items is a dead end), catalog order within each group. */
export function pickRelated<T extends { stock: number }>(rows: T[], limit: number): T[] {
  return [...rows.filter((r) => r.stock > 0), ...rows.filter((r) => r.stock <= 0)].slice(0, limit);
}

/** Fresh price/stock/rating for the compare tray (its saved copy lives in the visitor's browser and goes stale). Visible products of THIS tenant only; unknown/hidden ids are simply absent. */
export async function getCompareSnapshot(tenantId: string, ids: string[]): Promise<CatalogProduct[]> {
  const clean = [...new Set(ids.filter((x) => typeof x === "string" && x.length > 0 && x.length <= MAX_ID_LENGTH))].slice(0, 3);
  if (clean.length === 0) return [];
  const tenantDefault = await readTenantLowStockDefault(tenantId);
  const rows = await withTenantContext(tenantId, (tx) => tx.product.findMany({ where: { tenantId, ...VISIBLE_PRODUCT, id: { in: clean } }, select: CARD_SELECT }));
  return rows.map((p) => toCatalogProduct(p, tenantDefault));
}

/**
 * F-2180: the instant-search suggestions. One lean query (name, SKU or category contains the term, five rows, visible products only): no
 * count, no facets and no fuzzy fallback, so a keystroke costs one statement. Full typo-tolerant search stays on /products.
 */
export async function suggestProductsLean(tenantId: string, term: string): Promise<{ id: string; name: string; priceLabel: string; image: string | null; categoryName: string }[]> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.product.findMany({
      where: {
        tenantId,
        ...VISIBLE_PRODUCT,
        OR: [{ name: { contains: term, mode: "insensitive" } }, { sku: { contains: term, mode: "insensitive" } }, { category: { name: { contains: term, mode: "insensitive" } } }],
      },
      select: { id: true, name: true, price: true, currency: true, images: true, category: { select: { name: true } } },
      orderBy: { id: "desc" },
      take: 5,
    })
  );
  return rows.map((p) => ({ id: p.id, name: p.name, priceLabel: formatPrice(p.price.toString(), p.currency), image: safeImageUrl(p.images[0]), categoryName: p.category.name }));
}
