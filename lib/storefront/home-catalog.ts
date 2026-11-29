import { withTenantContext } from "@/lib/auth-db";
import { safeImageUrl } from "@/lib/storefront/home-content";

// Module 7.2 — the live commerce data behind the Storefront Home page's Categories and Products
// sections (Module 6.3's Category / 6.4's Product). NOT SectionContent, and NOT cached: both are
// small, indexed, tenant-scoped reads, and a product the tenant just archived must not linger on
// the public Home page for a cache TTL.
//
// Tenant isolation is enforced twice, like every tenant-scoped read in this project: every query
// runs inside withTenantContext (RLS: Category/Product policies admit only app.tenant_id's rows)
// AND filters `tenantId` explicitly in its WHERE.

export const HOME_CATEGORY_LIMIT = 6; // the original static grid's size (data/categories.ts had 6)
export const HOME_PRODUCT_LIMIT = 4; // the original `PRODUCTS.slice(0, 4)`

export type HomeCategory = {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  image: string | null;
  productCount: number;
};

export type HomeProduct = {
  id: string;
  name: string;
  description: string;
  priceLabel: string;
  image: string | null;
  rating: string | null;
  categoryName: string;
};

/** F-2165: totals are counted over the WHOLE store (not the six categories shown): products that are visible, and categories holding one. */
export type HomeCatalog = { categories: HomeCategory[]; products: HomeProduct[]; totals: { products: number; categories: number } };

// "Visible on the storefront" = active and not archived (Module 6.4's soft-delete), the same
// definition the category product-count uses below so a card's count matches what a farmer can
// actually find.
// Exported (Module 7.3): the /products catalog, detail page and add-to-cart action reuse this exact
// definition rather than re-typing it.
export const VISIBLE_PRODUCT = { isActive: true, archivedAt: null } as const;

export function formatPrice(amount: string, currency: string): string {
  try {
    const n = Number(amount);
    const base = new Intl.NumberFormat("en-US", { style: "currency", currency });
    // Prices are stored with 2 decimals. Some currencies (PKR in current ICU, JPY...) format with 0, which
    // would round 1234567.89 to 1,234,568 while the amount charged keeps its fraction: show it when present.
    if (Number.isFinite(n) && Math.round(n * 100) % 100 !== 0 && (base.resolvedOptions().maximumFractionDigits ?? 2) < 2) {
      return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
    }
    return base.format(n);
  } catch {
    return `${currency} ${amount}`;
  }
}

async function readHomeCatalog(tenantId: string): Promise<HomeCatalog> {
  return withTenantContext(tenantId, async (tx) => {
    const [categories, counts, products, categoryTotal] = await Promise.all([
      tx.category.findMany({
        // Only categories with at least one visible product: an empty card ("0 products") is a dead
        // end, and would also eat one of the HOME_CATEGORY_LIMIT slots from a stocked category.
        where: { tenantId, products: { some: { tenantId, ...VISIBLE_PRODUCT } } },
        select: { id: true, name: true, description: true, icon: true, image: true },
        orderBy: { name: "asc" },
        take: HOME_CATEGORY_LIMIT,
      }),
      tx.product.groupBy({
        by: ["categoryId"],
        where: { tenantId, ...VISIBLE_PRODUCT },
        _count: { _all: true },
      }),
      // Selection logic preserved from the pre-migration component: `PRODUCTS.slice(0, 4)` — the
      // FIRST four products of the catalog, in catalog order. The schema has no featured flag and
      // Product has no createdAt column (see app/api/dashboard/products/route.ts), so "catalog
      // order" is creation order via the cuid primary key (cuids are timestamp-prefixed) — for a
      // seeded tenant this is exactly prisma/seed/default-catalog.ts's DEFAULT_PRODUCTS order.
      // Not a new "featured"/"recent" rule; a tenant-configurable pick is Module 9's to add.
      tx.product.findMany({
        // F-2167: the home tiles are buyable now: in stock, and a restricted product only with its label (the cart's sellable rule).
        where: { tenantId, ...VISIBLE_PRODUCT, stock: { gt: 0 }, OR: [{ regulatoryClass: "general_use" }, { approvedLabelUrl: { not: null } }] },
        select: {
          id: true,
          name: true,
          description: true,
          price: true,
          currency: true,
          images: true,
          rating: true,
          category: { select: { name: true } },
          _count: { select: { reviews: { where: { hiddenAt: null } } } },
        },
        orderBy: { id: "asc" },
        take: HOME_PRODUCT_LIMIT,
      }),
      tx.category.count({ where: { tenantId, products: { some: { tenantId, ...VISIBLE_PRODUCT } } } }),
    ]);

    const countByCategory = new Map(counts.map((c) => [c.categoryId, c._count._all]));
    const totals = { products: counts.reduce((n, c) => n + c._count._all, 0), categories: categoryTotal };
    return {
      totals,
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        icon: c.icon,
        image: safeImageUrl(c.image),
        productCount: countByCategory.get(c.id) ?? 0,
      })),
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        priceLabel: formatPrice(p.price.toString(), p.currency),
        image: safeImageUrl(p.images[0]),
        // HONESTY: shown only when real visible reviews back it (seeded values are not social proof).
        rating: p.rating === null || p._count.reviews <= 0 ? null : Number(p.rating).toFixed(1),
        categoryName: p.category.name,
      })),
    };
  });
}

/**
 * Never throws: a failed read logs and returns an empty catalog, which omits both sections (the
 * same graceful zero-state a brand-new tenant gets) instead of erroring the whole Home page.
 */
export async function getHomeCatalog(tenantId: string): Promise<HomeCatalog> {
  try {
    return await readHomeCatalog(tenantId);
  } catch (err) {
    console.error(`[storefront] Home catalog read failed for tenant ${tenantId}; omitting Categories/Products`, err);
    return { categories: [], products: [], totals: { products: 0, categories: 0 } };
  }
}
