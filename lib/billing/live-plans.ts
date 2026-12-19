import { prisma } from "@/lib/prisma";
import { STATIC_CUSTOM_PAGES_CAP } from "@/lib/cms/custom-pages-shared";
import { getPlanSummary, getPlanFeatureRows, PLAN_FEATURE_KEYS, type PlanSummary, type PlanTier } from "@/lib/plans";

// Module 13.1: the public Pricing page and teaser read the SAME Plan.listPrice the Super Admin edits (SRS 1.4 / 2.5.1).
// lib/plans.ts stays the copy/description source and the fallback if the table cannot be read.
export async function getLivePlanSummary(): Promise<readonly PlanSummary[]> {
  const base = getPlanSummary();
  try {
    const rows = await prisma.plan.findMany({ select: { tier: true, listPrice: true } });
    return base.map((p) => {
      const row = rows.find((r) => r.tier === p.tier);
      if (!row) return p;
      const major = Number(row.listPrice);
      const label = Number.isInteger(major) ? String(major) : major.toFixed(2);
      return { ...p, price: major, priceLabel: `$${label}/mo` };
    });
  } catch (err) {
    console.error("[pricing] live plan read failed, using static data:", err instanceof Error ? err.message : err);
    return base;
  }
}

// The Pricing page's feature ticks and limits read the SAME FeatureFlag rows the Super Admin matrix edits and enforcement uses,
// so a tier can never be advertised with a feature or limit it does not have. lib/plans.ts is the fallback if the table cannot be read.
export interface TierFeatures { enabled: ReadonlySet<string>; staffSeats: string; storage: string; /** 17.13: custom storefront pages cap, e.g. "3" / "Unlimited" (additive). */ customPages: string }
export type TierFeatureMap = Record<PlanTier, TierFeatures>;
export interface FlagRow { tier: string; featureKey: string; enabled: boolean; numericLimit: number | null }

const TIERS: readonly PlanTier[] = ["startup", "standard", "business"];

/** Pure: static plans.ts defaults overlaid with whatever FeatureFlag rows exist. */
export function overlayTierFeatures(flags: readonly FlagRow[]): TierFeatureMap {
  const out = {} as TierFeatureMap;
  for (const tier of TIERS) {
    const rows = getPlanFeatureRows(tier);
    const enabled = new Set(rows.filter((r) => r.key !== "staff-seats" && r.key !== "storage").map((r) => r.key));
    const label = (prefix: string) => rows.find((r) => r.label.startsWith(prefix + ":"))?.label.slice(prefix.length + 2) ?? "-";
    let staffSeats = label("Staff seats");
    let storage = label("Storage");
    const staticCap = STATIC_CUSTOM_PAGES_CAP[tier];
    let customPages = staticCap === null ? "Unlimited" : String(staticCap);
    for (const f of flags.filter((x) => x.tier === tier)) {
      if (f.featureKey === "custom-pages" && f.enabled) customPages = f.numericLimit === null ? "Unlimited" : String(f.numericLimit); // a disabled row falls back to the static cap (same rule as getCustomPagesCap)
      if (f.featureKey === "staff-seats") staffSeats = !f.enabled ? "-" : f.numericLimit === null ? "Unlimited" : `Owner + ${Math.max(0, f.numericLimit - 1)}`;
      else if (f.featureKey === "storage-gb") storage = !f.enabled ? "-" : f.numericLimit === null ? "Unlimited" : `${f.numericLimit} GB`;
      else if (PLAN_FEATURE_KEYS.has(f.featureKey)) { if (f.enabled) enabled.add(f.featureKey); else enabled.delete(f.featureKey); }
    }
    out[tier] = { enabled, staffSeats, storage, customPages };
  }
  return out;
}

export async function getLiveTierFeatures(): Promise<TierFeatureMap> {
  try {
    return overlayTierFeatures(await prisma.featureFlag.findMany({ select: { tier: true, featureKey: true, enabled: true, numericLimit: true } }));
  } catch (err) {
    console.error("[pricing] live feature matrix read failed, using static data:", err instanceof Error ? err.message : err);
    return overlayTierFeatures([]);
  }
}
