import type { Prisma } from "@prisma/client";
import type { ProductInput } from "@/lib/product-validation";

// Module 6.4 create path, extracted (Module 12.1) so the single-product POST route and the bulk CSV
// import share ONE implementation of "category must belong to this tenant, SKU must be unique for this
// tenant, then insert". The input must already have passed productBaseSchema + validateRegulatoryGate.

export type ProductCreateErrorCode = "INVALID_CATEGORY" | "DUPLICATE_SKU";

export function productCreateError(code: ProductCreateErrorCode): Error & { code: ProductCreateErrorCode } {
  return Object.assign(new Error(code === "INVALID_CATEGORY" ? "invalid_category" : "duplicate_sku"), { code });
}

export async function createProductInTx(tx: Prisma.TransactionClient, tenantId: string, input: ProductInput) {
  const category = await tx.category.findFirst({ where: { id: input.categoryId, tenantId }, select: { id: true } });
  if (!category) throw productCreateError("INVALID_CATEGORY");
  if (input.sku) {
    const existingSku = await tx.product.findFirst({ where: { tenantId, sku: input.sku }, select: { id: true } });
    if (existingSku) throw productCreateError("DUPLICATE_SKU");
  }
  return tx.product.create({
    data: {
      tenantId,
      name: input.name,
      description: input.description,
      categoryId: input.categoryId,
      price: input.price,
      currency: input.currency,
      images: input.images,
      stock: input.stock,
      lowStockThreshold: input.lowStockThreshold ?? null,
      sku: input.sku ?? null,
      roleTag: input.roleTag ?? null,
      regulatoryClass: input.regulatoryClass,
      approvedLabelUrl: input.approvedLabelUrl ?? null,
      requiresApplicatorCredential: input.requiresApplicatorCredential,
      isActive: input.isActive,
    },
  });
}
