import type { Prisma } from "@prisma/client";
import type { CropDTO, DosageConfigDTO, DosageUnitValue, StageEntry, TargetEntry, UnconfiguredProductDTO } from "./shared";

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
    include: { product: { select: { id: true, name: true, images: true, price: true, currency: true, stock: true, regulatoryClass: true, approvedLabelUrl: true, targetCrops: true } } },
    orderBy: { product: { name: "asc" } },
    take: 1000,
  });
  return rows.map(toConfigDTO);
}

/** Dashboard table: every config whose product is not archived (inactive products stay editable). */
export async function listDosageConfigsForDashboard(tx: Prisma.TransactionClient, tenantId: string): Promise<DosageConfigDTO[]> {
  const rows = await tx.productDosageConfig.findMany({
    where: { tenantId, product: { tenantId, archivedAt: null } },
    include: { product: { select: { id: true, name: true, images: true } } },
    orderBy: { product: { name: "asc" } },
    take: 1000,
  });
  return rows.map(toConfigDTO);
}

export async function listUnconfiguredProducts(tx: Prisma.TransactionClient, tenantId: string): Promise<UnconfiguredProductDTO[]> {
  const rows = await tx.product.findMany({
    where: { tenantId, ...LIVE_PRODUCT, dosageConfig: null },
    select: { id: true, name: true, images: true },
    orderBy: { name: "asc" },
    take: 1000,
  });
  return rows.map((p) => ({ id: p.id, name: p.name, image: p.images[0] ?? null }));
}

export async function listCrops(tx: Prisma.TransactionClient, tenantId: string): Promise<CropDTO[]> {
  const rows = await tx.cropOption.findMany({ where: { tenantId }, orderBy: { name: "asc" }, take: 500 });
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
  packSizeValue?: { toNumber(): number } | null;
  waterLitersPerAcre?: { toNumber(): number } | null;
  sprayCount?: number | null;
  sprayIntervalDays?: number | null;
  preHarvestDays?: number | null;
  ppeNotes?: string | null;
  maxDoseValue?: { toNumber(): number } | null;
  maxApplicationsPerSeason?: number | null;
  reentryHours?: number | null;
  mixingNotes?: string | null;
  storageNotes?: string | null;
  restrictedUse?: boolean;
  methods?: string[];
  guidanceSource?: string | null;
  guidanceVersion?: string | null;
  guidanceVerifiedAt?: Date | null;
  stageMultipliers?: unknown;
  targetMultipliers?: unknown;
  seedDosePer100kg?: { toNumber(): number } | null;
  incompatibleProductIds?: string[];
  product: { regulatoryClass?: string; approvedLabelUrl?: string | null; id: string; name: string; images: string[]; price?: { toNumber(): number }; currency?: string; stock?: number; targetCrops?: string[] };
}

/** JSON from the DB to clean entries: a multiplier that arrives as a string ("1.20") or garbage never reaches the maths as a non-number. */
export function namedMultipliers(v: unknown): { name: string; multiplier: number; kind?: string }[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((e) => {
    if (!e || typeof e !== "object") return [];
    const r = e as Record<string, unknown>;
    const m = typeof r.multiplier === "string" && r.multiplier.trim() !== "" ? Number(r.multiplier) : r.multiplier;
    if (typeof r.name !== "string" || typeof m !== "number" || !Number.isFinite(m)) return [];
    return [{ name: r.name, multiplier: m, ...(typeof r.kind === "string" ? { kind: r.kind } : {}) }];
  });
}

export function toConfigDTO(r: ConfigWithProduct): DosageConfigDTO {
  return {
    id: r.id,
    productId: r.productId,
    productName: r.product.name,
    productImage: r.product.images[0] ?? null,
    labelCrops: r.product.targetCrops ?? [],
    baseDoseValue: r.baseDoseValue.toNumber(),
    baseDoseUnit: r.baseDoseUnit as DosageUnitValue,
    description: r.description,
    packSizeValue: r.packSizeValue?.toNumber() ?? null,
    waterLitersPerAcre: r.waterLitersPerAcre?.toNumber() ?? null,
    sprayCount: r.sprayCount ?? null,
    sprayIntervalDays: r.sprayIntervalDays ?? null,
    preHarvestDays: r.preHarvestDays ?? null,
    ppeNotes: r.ppeNotes ?? null,
    maxDoseValue: r.maxDoseValue?.toNumber() ?? null,
    maxApplicationsPerSeason: r.maxApplicationsPerSeason ?? null,
    reentryHours: r.reentryHours ?? null,
    mixingNotes: r.mixingNotes ?? null,
    storageNotes: r.storageNotes ?? null,
    restrictedUse: r.restrictedUse ?? false,
    methods: r.methods && r.methods.length > 0 ? r.methods : ["foliar"],
    guidanceSource: r.guidanceSource ?? null,
    guidanceVersion: r.guidanceVersion ?? null,
    guidanceVerifiedAt: r.guidanceVerifiedAt ? r.guidanceVerifiedAt.toISOString() : null,
    stageMultipliers: namedMultipliers(r.stageMultipliers) as StageEntry[],
    targetMultipliers: namedMultipliers(r.targetMultipliers) as TargetEntry[],
    seedDosePer100kg: r.seedDosePer100kg?.toNumber() ?? null,
    incompatibleProductIds: r.incompatibleProductIds ?? [],
    ...(r.product.regulatoryClass !== undefined ? { regulatoryRestricted: r.product.regulatoryClass === "restricted_use", approvedLabelUrl: r.product.approvedLabelUrl ?? null } : {}),
    ...(r.product.price ? { price: r.product.price.toNumber() } : {}),
    ...(r.product.currency ? { currency: r.product.currency } : {}),
    ...(typeof r.product.stock === "number" ? { stock: r.product.stock } : {}),
  };
}

/**
 * The Prisma write payload for a parsed config. `verify` is the farmer-safety switch: saving WITHOUT it clears guidanceVerifiedAt, so
 * any edit of a verified config must be re-confirmed against the label before the storefront calculator prints a dose again.
 */
export function toConfigWriteData<T extends { verify: boolean }>(input: T): Omit<T, "verify" | "stageMultipliers" | "targetMultipliers"> & { guidanceVerifiedAt: Date | null; stageMultipliers?: Prisma.InputJsonValue; targetMultipliers?: Prisma.InputJsonValue } {
  const { verify, ...rest } = input;
  return { ...rest, guidanceVerifiedAt: verify ? new Date() : null } as never;
}
