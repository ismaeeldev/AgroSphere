import type { Prisma } from "@prisma/client";
import { defaultRoleTagFor } from "./categories";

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
const PURCHASABLE = { isActive: true, archivedAt: null } as const;

const select = {
  id: true,
  name: true,
  price: true,
  currency: true,
  images: true,
  category: { select: { name: true } },
} satisfies Prisma.ProductSelect;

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
    const p = await tx.product.findFirst({ where: { id: rule.overrideProductId, tenantId, ...PURCHASABLE }, select });
    return p ? [toProductDTO(p)] : [];
  }
  if (rule?.overrideCategoryId) {
    const rows = await tx.product.findMany({
      where: { tenantId, categoryId: rule.overrideCategoryId, ...PURCHASABLE },
      select,
      orderBy,
      take: MAX_RECOMMENDED_PRODUCTS,
    });
    return rows.map(toProductDTO);
  }
  const roleTag = defaultRoleTagFor(categoryId);
  const rows = await tx.product.findMany({
    where: { tenantId, roleTag, ...PURCHASABLE },
    select,
    orderBy,
    take: MAX_RECOMMENDED_PRODUCTS,
  });
  return rows.map(toProductDTO);
}
