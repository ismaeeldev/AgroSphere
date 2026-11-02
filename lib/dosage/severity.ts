import type { SeverityLevel } from "./shared";

// Module 9.3 (SRS 3.8.3) - the EXACT contract the later AI safety-anomaly-check module (SRS 2.6.2)
// and the Storefront Precision Dose Calculator use to read severity multipliers. The three levels
// are literal Tenant columns today; callers never need to know that, so a future change of the
// storage model stays invisible to them.
type DecimalLike = number | string | { toNumber(): number };

export interface TenantSeverityFields {
  severityMultiplierLow: DecimalLike;
  severityMultiplierModerate: DecimalLike;
  severityMultiplierSevere: DecimalLike;
}

function toNum(v: DecimalLike): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") return Number(v);
  return v.toNumber();
}

export function getSeverityMultiplier(tenant: TenantSeverityFields, level: SeverityLevel): number {
  switch (level) {
    case "low":
      return toNum(tenant.severityMultiplierLow);
    case "moderate":
      return toNum(tenant.severityMultiplierModerate);
    case "severe":
      return toNum(tenant.severityMultiplierSevere);
    default:
      throw new Error(`Unknown severity level: ${String(level)}`);
  }
}

export const TENANT_SEVERITY_SELECT = {
  severityMultiplierLow: true,
  severityMultiplierModerate: true,
  severityMultiplierSevere: true,
} as const;
