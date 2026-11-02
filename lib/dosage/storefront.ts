import { withTenantContext } from "@/lib/auth-db";
import { listConfiguredDosageProducts, listCrops } from "./queries";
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
  try {
    return await fn();
  } catch (err) {
    console.error(`[precision-dose] ${label} query failed`, err);
    return null;
  }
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
