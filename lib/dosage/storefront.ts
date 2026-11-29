import { withTenantContext } from "@/lib/auth-db";
import { listConfiguredDosageProducts, listCrops } from "./queries";
import { cropOnLabel, CROP_NOT_ON_LABEL_MESSAGE } from "./crop-fit";
import { getSeverityMultiplier, TENANT_SEVERITY_SELECT } from "./severity";
import { SEVERITY_LEVELS, type CropDTO, type DosageConfigDTO, type SeverityLevel } from "./shared";

// Module 10.1 - the Storefront calculator's server-side data load. Reuses Module 9.3's exported
// reads verbatim (listCrops, listConfiguredDosageProducts, getSeverityMultiplier); nothing here
// re-derives their rules. Each of the three reads fails independently so one broken query shows
// an inline error on its own selector instead of blanking the whole form.

export type SeverityMultipliers = Record<SeverityLevel, number>;

export interface CalculatorData {
  crops: CropDTO[] | null; // null = the query failed
  products: DosageConfigDTO[] | null;
  severity: SeverityMultipliers | null;
}

async function safe<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  // One quick retry: a dropped pooled connection is the usual cause, and a second attempt almost always succeeds.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await fn();
    } catch (err) {
      console.error(`[precision-dose] ${label} query failed (attempt ${attempt})`, err);
      if (attempt === 2) return null;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return null;
}

export async function loadCalculatorData(tenantId: string): Promise<CalculatorData> {
  const [crops, products, severity] = await Promise.all([
    safe("crops", () => withTenantContext(tenantId, (tx) => listCrops(tx, tenantId))),
    safe("products", () => withTenantContext(tenantId, (tx) => listConfiguredDosageProducts(tx, tenantId))),
    safe("severity", async () => {
      const tenant = await withTenantContext(tenantId, (tx) =>
        tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: TENANT_SEVERITY_SELECT })
      );
      const out = {} as SeverityMultipliers;
      for (const level of SEVERITY_LEVELS) out[level] = getSeverityMultiplier(tenant, level);
      return out;
    }),
  ]);
  return { crops, products, severity };
}

/** Server-side re-check used by Add to Cart: does this product STILL have a config and is it still live? */
export async function isProductStillConfigured(tenantId: string, productId: string): Promise<boolean> {
  const rows = await withTenantContext(tenantId, (tx) => listConfiguredDosageProducts(tx, tenantId));
  return rows.some((r) => r.productId === productId);
}

// ---- server re-check of the calculator (exact maths, ./plan) ---------------------------------------------------------------
import { computeDosePlan, type DoseMethod, type PlanResult } from "./plan";
import type { AreaUnit } from "./calc";

export interface ServerDoseInput {
  productId: string;
  cropId: string;
  severity: SeverityLevel;
  areaText: string;
  areaUnit: AreaUnit;
  method: DoseMethod;
  stageName?: string | null;
  targetName?: string | null;
  seedKgText?: string;
  tankLiters?: number | null;
  waterLitersPerAcre?: number | null;
}

/**
 * Authoritative dose plan from the tenant's OWN config (never from numbers the browser computed): the product must still be live and
 * configured AND verified, the crop must exist for this tenant, the severity multiplier is the tenant's. null = a stale / forged
 * id; a refusal carries the reason (unverified guidance, bad area, unsupported method).
 */
export async function computeServerDosePlan(tenantId: string, input: ServerDoseInput): Promise<PlanResult | null> {
  if (!(SEVERITY_LEVELS as readonly string[]).includes(input.severity)) return null;
  const data = await loadCalculatorData(tenantId);
  if (!data.crops || !data.products || !data.severity) return null;
  const crop = data.crops.find((c) => c.id === input.cropId);
  const config = data.products.find((p) => p.productId === input.productId);
  if (!crop || !config) return null;
  // F-2752: refuse a crop that is not on the product's label (only when the store recorded label crops for it).
  const labelCrops = await withTenantContext(tenantId, (tx) => tx.product.findFirst({ where: { id: input.productId, tenantId }, select: { targetCrops: true } })).then((p) => p?.targetCrops ?? []).catch(() => [] as string[]);
  if (!cropOnLabel(labelCrops, crop.name)) return { ok: false, code: "crop_not_on_label", message: CROP_NOT_ON_LABEL_MESSAGE(crop.name, labelCrops) };
  return computeDosePlan({
    config,
    cropMultiplier: crop.multiplier,
    severityMultiplier: data.severity[input.severity],
    areaText: input.areaText,
    areaUnit: input.areaUnit,
    method: input.method,
    stageName: input.stageName ?? null,
    targetName: input.targetName ?? null,
    seedKgText: input.seedKgText,
    tankLiters: input.tankLiters ?? null,
    waterLitersPerAcre: input.waterLitersPerAcre ?? null,
    price: config.price ?? null,
    stock: config.stock ?? null,
  });
}
