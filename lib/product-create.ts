import type { Prisma } from "@prisma/client";
import type { ProductInput } from "@/lib/product-validation";
import { assertRestrictedActivationAllowed } from "@/lib/regulatory-review";

// Module 6.4 create path, extracted (Module 12.1) so the single-product POST route and the bulk CSV
// import share ONE implementation of "category must belong to this tenant, SKU must be unique for this
// tenant, then insert". The input must already have passed productBaseSchema + validateRegulatoryGate.

export type ProductCreateErrorCode = "INVALID_CATEGORY" | "DUPLICATE_SKU";

export function productCreateError(code: ProductCreateErrorCode): Error & { code: ProductCreateErrorCode } {
  return Object.assign(new Error(code === "INVALID_CATEGORY" ? "invalid_category" : "duplicate_sku"), { code });
}

export async function createProductInTx(tx: Prisma.TransactionClient, tenantId: string, input: ProductInput) {
  await assertRestrictedActivationAllowed(tx, tenantId, input.regulatoryClass, input.isActive); // SA-026
  const category = await tx.category.findFirst({ where: { id: input.categoryId, tenantId }, select: { id: true } });
  if (!category) throw productCreateError("INVALID_CATEGORY");
  if (input.sku) {
    const hit = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Product" WHERE "tenantId" = ${tenantId} AND lower(btrim("sku")) = ${input.sku.trim().toLowerCase()} LIMIT 1`;
    if (hit.length) throw productCreateError("DUPLICATE_SKU");
  }
  // Money safety: every product is priced in the tenant's single currency (checkout is single-currency).
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { defaultCurrency: true } });
  const currency = tenant?.defaultCurrency ?? input.currency;
  return tx.product.create({
    data: {
      tenantId,
      name: input.name,
      description: input.description,
      categoryId: input.categoryId,
      price: input.price,
      currency,
      images: input.images,
      stock: input.stock,
      lowStockThreshold: input.lowStockThreshold ?? null,
      sku: input.sku ?? null,
      roleTag: input.roleTag ?? null,
      regulatoryClass: input.regulatoryClass,
      approvedLabelUrl: input.approvedLabelUrl ?? null,
      requiresApplicatorCredential: input.requiresApplicatorCredential,
      stockExpiryDate: input.stockExpiryDate ? new Date(input.stockExpiryDate) : null,
      lotNumber: input.lotNumber ?? null,
      dangerousGoods: input.dangerousGoods === true,
      packLabel: input.packLabel ?? null,
      packSize: input.packSize ?? null,
      targetCrops: input.targetCrops ?? [],
      packUnit: input.packSize != null ? (input.packUnit ?? null) : null,
      taxCode: input.taxCode ?? null,
      costPrice: input.costPrice ?? null,
      activeIngredient: input.activeIngredient ?? null,
      formulation: input.formulation ?? null,
      registrationNumber: input.registrationNumber ?? null,
      registrationCountry: input.registrationCountry ?? null,
      maxQtyPerOrder: input.maxQtyPerOrder ?? null,
      maxQtyPer30Days: input.maxQtyPer30Days ?? null,
      minQtyPerOrder: input.minQtyPerOrder ?? null,
      qtyStep: input.qtyStep ?? null,
      isActive: input.isActive,
    },
  });
}
