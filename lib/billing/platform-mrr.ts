import { prisma } from "@/lib/prisma";

// Module 13.1 - THE platform MRR computation. Module 13.2 must import getPlatformMRR from here and never recompute it.
//
// F-601: only tenants WITH a Stripe subscription count (trial / not-yet-subscribed tenants pay nothing, so they are not MRR).
// A locked price never exceeds the current list price (SD-121), the same rule as lib/billing/pricing.ts effectivePrice.
//
// Units: INTEGER MINOR UNITS (cents, USD). Population: tenants with status = 'active' (suspended tenants are not paying),
// not soft-deleted, not demo. Each tenant counts at its EFFECTIVE monthly price: custom override, else the locked price while the
// 12-month grandfather window is open, else the plan's CURRENT list price. One bounded GROUP BY, no row loop. The SQL window test
// (priceLockedAt + interval '12 months' > now) is the same month-clamped arithmetic as lib/billing/period.ts lockExpiresAt.

export interface MrrTierRow {
  tier: "startup" | "standard" | "business";
  activeSubscriptions: number;
  mrrMinor: number;
}

export async function getPlatformMRRByTier(now: Date = new Date()): Promise<MrrTierRow[]> {
  const rows = await prisma.$queryRaw<{ tier: MrrTierRow["tier"]; n: number; mrr: bigint }[]>`
    SELECT t."plan"::text AS tier,
           count(*)::int AS n,
           COALESCE(sum(
             CASE
               WHEN t."customPriceOverride" IS NOT NULL THEN round(t."customPriceOverride" * 100)
               WHEN t."priceLockedAt" IS NOT NULL AND t."lockedPriceMinor" IS NOT NULL
                    AND t."priceLockedAt" + interval '12 months' > ${now}::timestamp THEN LEAST(t."lockedPriceMinor", round(p."listPrice" * 100))
               ELSE round(p."listPrice" * 100)
             END), 0)::bigint AS mrr
    FROM "Tenant" t
    JOIN "Plan" p ON p."tier" = t."plan"
    WHERE t."status" = 'active' AND t."isDemo" = false AND t."deletedAt" IS NULL
      AND t."stripeSubscriptionId" IS NOT NULL AND t."subscriptionStatus" IS DISTINCT FROM 'trialing'
    GROUP BY t."plan"`;
  const byTier = new Map(rows.map((r) => [r.tier, r]));
  return (["startup", "standard", "business"] as const).map((tier) => ({
    tier,
    activeSubscriptions: byTier.get(tier)?.n ?? 0,
    mrrMinor: Number(byTier.get(tier)?.mrr ?? 0),
  }));
}

/** Total platform MRR in integer minor units (cents). */
export async function getPlatformMRR(): Promise<number> {
  const tiers = await getPlatformMRRByTier();
  return tiers.reduce((sum, t) => sum + t.mrrMinor, 0);
}
