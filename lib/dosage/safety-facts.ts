// F-1007: waiting periods the shopper must see on the product page. Only VERIFIED guidance is shown (same rule as the dose calculator:
// a source, a verification date and a label maximum), so an unreviewed number is never presented as label advice.
import { isGuidanceVerified } from "./plan";

export interface SafetyFacts { preHarvestDays: number | null; reentryHours: number | null; source: string }

export function safetyFactsFrom(c: {
  preHarvestDays: number | null; reentryHours: number | null; guidanceSource: string | null; guidanceVerifiedAt: Date | string | null; maxDoseValue: unknown;
}): SafetyFacts | null {
  const max = c.maxDoseValue === null || c.maxDoseValue === undefined ? null : Number(c.maxDoseValue);
  if (!isGuidanceVerified({ guidanceSource: c.guidanceSource, guidanceVerifiedAt: c.guidanceVerifiedAt === null ? null : String(c.guidanceVerifiedAt), maxDoseValue: max })) return null;
  if (c.preHarvestDays === null && c.reentryHours === null) return null;
  return { preHarvestDays: c.preHarvestDays, reentryHours: c.reentryHours, source: (c.guidanceSource ?? "").trim() };
}
