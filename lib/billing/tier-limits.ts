import type { PlanTier } from "@/lib/plans";
import { getNumericLimit } from "@/lib/billing/feature-flags";

// F-610: ONE resolver for seat and storage limits. The live feature matrix (FeatureFlag rows, which also drive the pricing page and the DB seat trigger)
// is the source; the static values are only the fallback when a row is missing or disabled.
export const STATIC_SEAT_CAP: Record<PlanTier, number | null> = { startup: 3, standard: 6, business: null };
export const STATIC_STORAGE_CAP_GB: Record<PlanTier, number | null> = { startup: 2, standard: 10, business: 50 };

export interface TierLimits { seats: number | null; storageGb: number | null }

export async function getTierLimits(tier: PlanTier): Promise<TierLimits> {
  const [s, g] = await Promise.all([getNumericLimit(tier, "staff-seats"), getNumericLimit(tier, "storage-gb")]);
  return {
    seats: s.found && s.enabled ? s.limit : STATIC_SEAT_CAP[tier],
    storageGb: g.found && g.enabled ? g.limit : STATIC_STORAGE_CAP_GB[tier],
  };
}

/** Pure: which limits a tenant's current usage would exceed under `limits`. */
export function overQuotaFor(limits: TierLimits, staffSeatsUsed: number, storageUsedBytes: number | bigint): string[] {
  const over: string[] = [];
  if (limits.seats !== null && staffSeatsUsed > limits.seats) over.push(`staff seats ${staffSeatsUsed}/${limits.seats}`);
  if (limits.storageGb !== null && Number(storageUsedBytes) > limits.storageGb * 1024 ** 3) over.push("storage above the new plan limit");
  return over;
}
