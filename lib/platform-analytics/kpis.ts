// Super Admin audit C - pure KPI helpers + the metric DEFINITIONS map. Agent D renders the definitions as tooltips; nothing here touches the DB.

export type KpiKey =
  | "mrr" | "arr" | "revenue_per_plan" | "active_tenants" | "signups" | "churn" | "churn_rate" | "net_revenue_retention"
  | "plan_mix" | "gmv" | "dormant" | "leaderboard" | "ai_usage" | "ai_cost" | "pgvector_size" | "cohort_retention";

export interface KpiDefinition { label: string; definition: string; population: string; period: string; caveat?: string }

export const KPI_DEFINITIONS: Record<KpiKey, KpiDefinition> = {
  mrr: { label: "MRR", definition: "Sum of each paying tenant's effective monthly subscription price, in USD.", population: "Active, non-demo, non-deleted tenants. Suspended tenants are not paying and are excluded.", period: "Point in time (now).", caveat: "Effective price = custom override, else the locked price while the 12-month grandfather window is open, else the current plan list price." },
  arr: { label: "ARR", definition: "Annual run rate = MRR x 12.", population: "Same as MRR.", period: "Point in time (now).", caveat: "A run-rate projection, not recognised revenue." },
  revenue_per_plan: { label: "Revenue per plan", definition: "MRR split by plan tier, with the number of paying subscriptions per tier.", population: "Same as MRR.", period: "Point in time (now)." },
  active_tenants: { label: "Active tenants", definition: "Tenants whose status is active.", population: "Non-demo, non-deleted tenants.", period: "Point in time (now)." },
  signups: { label: "Signups", definition: "Tenants created in the bucket (UTC calendar day, or month for All time).", population: "Non-demo tenants, including since-deleted ones so history never shrinks.", period: "Selected window; the newest bucket is partial until it ends." },
  churn: { label: "Churn", definition: "Tenants that left in the bucket: soft-deleted, or currently suspended/cancelled, dated by deletion or suspension time.", population: "Non-demo tenants.", period: "Selected window.", caveat: "A reactivated or restored tenant is not churn. A billing suspension counts until the tenant is reactivated." },
  churn_rate: { label: "Churn rate", definition: "Churned tenants in the window divided by tenants that existed at the window start.", population: "Non-demo tenants.", period: "Selected window.", caveat: "Null when no tenant existed at the window start." },
  net_revenue_retention: { label: "Net revenue retention", definition: "Not computed: needs a per-tenant MRR history that is not stored yet.", population: "n/a", period: "n/a", caveat: "Use cohort retention (logo retention) until daily MRR snapshots exist." },
  plan_mix: { label: "Plan mix", definition: "Tenants per plan tier.", population: "Non-demo, non-deleted tenants that are active or suspended (pending and rejected have no subscription).", period: "Point in time (now).", caveat: "Includes suspended tenants, so it can exceed the paying count behind MRR." },
  gmv: { label: "GMV", definition: "Order value across all tenants, net of refunds and of the disputed amount of lost disputes, per currency (never converted).", population: "Revenue-status orders of non-demo tenants.", period: "Trailing 30 days, the 30 days before, and lifetime.", caveat: "Currencies are never mixed; there is no FX conversion." },
  dormant: { label: "Dormant tenants", definition: "Active, onboarded tenants older than the window with fewer orders than the threshold in the window, or no dashboard login in the window.", population: "Active, Stripe-onboarded, non-demo, non-deleted tenants.", period: "Rolling window set in Settings (default threshold and days).", caveat: "Login activity is derived from live sessions, so it errs towards flagging." },
  leaderboard: { label: "Leaderboard", definition: "Top tenants by net revenue (one currency), paid order count, or AI usage (chat user messages + diagnoses).", population: "Revenue and orders: non-demo. AI: includes demo tenants (flagged).", period: "Rolling 7, 30 or 90 days, or all time.", caveat: "Ties break on tenant id so the order is stable." },
  ai_usage: { label: "AI usage", definition: "Chat user messages and diagnosis requests of Business tenants.", population: "Business-tier, non-deleted tenants, demo included.", period: "Trailing 30 days." },
  ai_cost: { label: "AI cost", definition: "Vendor spend recorded for Business tenants, per vendor; today's live counter comes from the hourly snapshot.", population: "Business-tier, non-deleted tenants, demo included (demo traffic is real vendor spend).", period: "Trailing 30 days; today from the hourly snapshot." },
  pgvector_size: { label: "pgvector size", definition: "On-disk size of the DocumentChunk table and its indexes.", population: "Whole table.", period: "Point in time; 30-day trend from daily snapshots.", caveat: "Row count is the planner estimate, not an exact count." },
  cohort_retention: { label: "Cohort retention", definition: "For each signup month, the share of tenants still not deleted/suspended after N months.", population: "Non-demo tenants.", period: "Signup month cohorts.", caveat: "Logo retention, not revenue retention." },
};

/** ARR in minor units = MRR x 12 (integer). */
export const arrFromMrr = (mrrMinor: number): number => Math.round(mrrMinor) * 12;

export type DeltaBasis = "ok" | "zero_base" | "no_data";
export interface Delta { pct: number | null; abs: number; direction: "up" | "down" | "flat"; basis: DeltaBasis }
/**
 * Period-over-period change. Zero base -> pct null (basis "zero_base", UI shows "new" or a dash), never Infinity/NaN. A negative base
 * is measured against |base| so the sign always reads as "better/worse". Non-finite input -> "no_data".
 */
export function periodDelta(current: number, prior: number): Delta {
  if (!Number.isFinite(current) || !Number.isFinite(prior)) return { pct: null, abs: 0, direction: "flat", basis: "no_data" };
  const abs = current - prior;
  const direction = abs > 0 ? "up" : abs < 0 ? "down" : "flat";
  if (prior === 0) return { pct: null, abs, direction, basis: "zero_base" };
  return { pct: Math.round((abs / Math.abs(prior)) * 1000) / 10, abs, direction, basis: "ok" };
}

/** churned / existingAtStart as a percentage (1 dp); null when nobody existed at the start. */
export function churnRatePct(churned: number, existingAtStart: number): number | null {
  if (!Number.isFinite(churned) || !Number.isFinite(existingAtStart) || existingAtStart <= 0) return null;
  return Math.round((Math.min(churned, existingAtStart) / existingAtStart) * 1000) / 10;
}

/** True when the bucket starting at `bucketStart` (UTC) has not finished at `now`. */
export function isPartialBucket(bucketStart: Date, unit: "day" | "month", now: Date): boolean {
  const end = unit === "day"
    ? Date.UTC(bucketStart.getUTCFullYear(), bucketStart.getUTCMonth(), bucketStart.getUTCDate() + 1)
    : Date.UTC(bucketStart.getUTCFullYear(), bucketStart.getUTCMonth() + 1, 1);
  return now.getTime() < end;
}
