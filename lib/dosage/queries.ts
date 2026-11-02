import type { Prisma } from "@prisma/client";
import type { CropDTO, DosageConfigDTO, DosageUnitValue, UnconfiguredProductDTO } from "./shared";

// Module 9.3 - read queries shared by the Dashboard pages and the later Storefront Precision Dose
// Calculator. Every function takes the caller's tenant-scoped `tx` (withTenantContext) so RLS and
// the explicit tenantId filter both apply.

const LIVE_PRODUCT = { isActive: true, archivedAt: null } as const;

/**
 * The Storefront calculator's medicine list: ONLY live products that HAVE a dosage config.
 * Un-configured products are excluded here, in the query itself (SRS 3.8.2), not by a UI filter.
 */
export async function listConfiguredDosageProducts(tx: Prisma.TransactionClient, tenantId: string): Promise<DosageConfigDTO[]> {
  const rows = await tx.productDosageConfig.findMany({
    where: { tenantId, product: { tenantId, ...LIVE_PRODUCT } },
    include: { product: { select: { id: true, name: true, images: true } } },
    orderBy: { product: { name: "asc" } },
  });
  return rows.map(toConfigDTO);
}

/** Dashboard table: every config whose product is not archived (inactive products stay editable). */
export async function listDosageConfigsForDashboard(tx: Prisma.TransactionClient, tenantId: string): Promise<DosageConfigDTO[]> {
  const rows = await tx.productDosageConfig.findMany({
    where: { tenantId, product: { tenantId, archivedAt: null } },
    include: { product: { select: { id: true, name: true, images: true } } },
    orderBy: { product: { name: "asc" } },
  });
  return rows.map(toConfigDTO);
}

export async function listUnconfiguredProducts(tx: Prisma.TransactionClient, tenantId: string): Promise<UnconfiguredProductDTO[]> {
  const rows = await tx.product.findMany({
    where: { tenantId, ...LIVE_PRODUCT, dosageConfig: null },
    select: { id: true, name: true, images: true },
    orderBy: { name: "asc" },
  });
  return rows.map((p) => ({ id: p.id, name: p.name, image: p.images[0] ?? null }));
}

export async function listCrops(tx: Prisma.TransactionClient, tenantId: string): Promise<CropDTO[]> {
  const rows = await tx.cropOption.findMany({ where: { tenantId }, orderBy: { name: "asc" } });
  return rows.map(toCropDTO);
}

export function toCropDTO(c: { id: string; name: string; icon: string; multiplier: { toNumber(): number } }): CropDTO {
  return { id: c.id, name: c.name, icon: c.icon, multiplier: c.multiplier.toNumber() };
}

interface ConfigWithProduct {
  id: string;
  productId: string;
  baseDoseValue: { toNumber(): number };
  baseDoseUnit: string;
  description: string;
  product: { id: string; name: string; images: string[] };
}

export function toConfigDTO(r: ConfigWithProduct): DosageConfigDTO {
  return {
    id: r.id,
    productId: r.productId,
    productName: r.product.name,
    productImage: r.product.images[0] ?? null,
    baseDoseValue: r.baseDoseValue.toNumber(),
    baseDoseUnit: r.baseDoseUnit as DosageUnitValue,
    description: r.description,
  };
}
