import type { Prisma } from "@prisma/client";
import { defaultRoleTagFor, hasDefaultProductMatch } from "./categories";

// Module 11.3 (SRS 3.12.2 / 4.9) - disease category -> purchasable product. ONLY ever called from the
// above-threshold branch of the service (the floor check runs first; this module never sees a below-threshold
// result, so a tenant override can never bypass the floor).

export interface DiagnosisProductDTO {
  id: string;
  name: string;
  price: string;
  currency: string;
  image: string | null;
  categoryName: string;
}

export const MAX_RECOMMENDED_PRODUCTS = 3;

// Archived / deactivated products are NEVER recommended (6.4 / 7.4 / 9.3 discipline).
// F-2732: a recommendation must be something the farmer can actually buy now: active, not archived, IN STOCK and not past its best-before date.
// (Filtering in the query, not after take: 3, so the cards are still filled from the in-stock products.)
const purchasable = () => ({
  isActive: true,
  archivedAt: null,
  stock: { gt: 0 },
  OR: [{ stockExpiryDate: null }, { stockExpiryDate: { gte: new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z") } }],
}) satisfies Prisma.ProductWhereInput;

const select = {
  id: true,
  name: true,
  price: true,
  currency: true,
  images: true,
  rating: true,
  category: { select: { name: true } },
  _count: { select: { reviews: true } },
} satisfies Prisma.ProductSelect;

// F-2743: a plain average lets one 5-star review beat 200 reviews at 4.8. Recommendations are ranked by a Bayesian (smoothed) average:
// the product's mean pulled toward a neutral prior with weight RATING_PRIOR_WEIGHT reviews. Few reviews -> close to the prior; many -> the mean.
export const RATING_PRIOR_MEAN = 4;
export const RATING_PRIOR_WEIGHT = 10;
export const RANKING_CANDIDATES = 50;

export function smoothedRating(rating: number | null, reviewCount: number): number {
  const avg = rating ?? RATING_PRIOR_MEAN;
  const n = Math.max(0, reviewCount);
  return (n * avg + RATING_PRIOR_WEIGHT * RATING_PRIOR_MEAN) / (n + RATING_PRIOR_WEIGHT);
}

/** Orders candidates by smoothed rating (desc), then name (asc), and keeps the first `limit`. Pure. */
export function rankForRecommendation<T extends { name: string; rating: { toString(): string } | number | null; _count: { reviews: number } }>(rows: T[], limit: number): T[] {
  const score = (r: T) => smoothedRating(r.rating === null ? null : Number(r.rating), r._count.reviews);
  return [...rows].sort((a, b) => score(b) - score(a) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).slice(0, limit);
}

type Row = Prisma.ProductGetPayload<{ select: typeof select }>;

export function toProductDTO(p: Row): DiagnosisProductDTO {
  return { id: p.id, name: p.name, price: p.price.toString(), currency: p.currency, image: p.images[0] ?? null, categoryName: p.category.name };
}

/**
 * Resolution order:
 *  1. tenant rule for (diseaseCategory) with overrideProductId  -> that product if still purchasable, else NONE
 *  2. tenant rule with overrideCategoryId                        -> purchasable products of that category
 *  3. otherwise automatic: products whose roleTag = the category's default (or the rule's) role tag
 * An override pointing at something no longer purchasable yields "no match" (never silently a different chemical).
 */
export async function findRecommendedProducts(
  tx: Prisma.TransactionClient,
  tenantId: string,
  categoryId: string,
): Promise<DiagnosisProductDTO[]> {
  const rule = await tx.diseaseProductMappingRule.findFirst({
    where: { tenantId, diseaseCategory: categoryId },
    select: { roleTag: true, overrideProductId: true, overrideCategoryId: true },
  });
  const orderBy: Prisma.ProductOrderByWithRelationInput[] = [{ rating: { sort: "desc", nulls: "last" } }, { name: "asc" }];

  if (rule?.overrideProductId) {
    const p = await tx.product.findFirst({ where: { id: rule.overrideProductId, tenantId, ...purchasable() }, select });
    return p ? [toProductDTO(p)] : [];
  }
  if (rule?.overrideCategoryId) {
    const rows = await tx.product.findMany({
      where: { tenantId, categoryId: rule.overrideCategoryId, ...purchasable() },
      select,
      orderBy,
      take: RANKING_CANDIDATES,
    });
    return rankForRecommendation(rows, MAX_RECOMMENDED_PRODUCTS).map(toProductDTO);
  }
  // F-2734: no default product for bacterial / viral conditions (a fungicide would be recommended for a disease it cannot treat).
  if (!hasDefaultProductMatch(categoryId)) return [];
  const roleTag = defaultRoleTagFor(categoryId);
  // F-2733: the diagnosis does not know the farmer's crop, so a product whose label lists crops cannot be shown for it (it may be
  // registered for a different crop). Automatic matches are limited to products with no crop list; a store's explicit override above still applies.
  const rows = await tx.product.findMany({
    where: { tenantId, roleTag, targetCrops: { isEmpty: true }, ...purchasable() },
    select,
    orderBy,
    take: RANKING_CANDIDATES,
  });
  return rankForRecommendation(rows, MAX_RECOMMENDED_PRODUCTS).map(toProductDTO);
}
