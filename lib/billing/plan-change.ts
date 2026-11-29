import type { PlanTier } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe/client";
import { errSummary } from "@/lib/stripe/err-summary";
import { effectivePrice, planChangeRule } from "./pricing";
import { updateSubscriptionPrice, type StripeLike } from "./stripe-subscription";

// Module 13.1 - plan-change billing. Money is integer MINOR units; every rounding is Math.round on a single division, so the
// charge and the credit of a mid-period change always sum exactly (credit = round(old*f), charge = round(new*f)).

/**
 * Prorated amount for the unused part of the period when a tenant moves to a different monthly price.
 * `fraction` of the period remaining = (periodEnd - now) / (periodEnd - periodStart), clamped to [0,1].
 * Result > 0 = extra charge now (upgrade); result < 0 = credit (downgrade proration, not used by our period_end rule).
 */
export function prorationMinor(oldMinor: number, newMinor: number, periodStart: Date, periodEnd: Date, now: Date): number {
  const span = periodEnd.getTime() - periodStart.getTime();
  if (span <= 0) return 0;
  const f = Math.min(1, Math.max(0, (periodEnd.getTime() - now.getTime()) / span));
  return Math.round(newMinor * f) - Math.round(oldMinor * f);
}

export type PlanChangeSyncResult = { synced: boolean; reason?: "no_subscription" | "no_change" | "no_plan" | "stripe_error"; mode?: "upgrade" | "relock"; priceMinor?: number };

/**
 * Pushes a tenant's NEW effective price to its platform-account Stripe subscription after an admin plan change
 * (downgrades apply from the next period, upgrades prorate now: planChangeRule). Best-effort: the DB plan change is already
 * committed, so a Stripe failure is returned (and logged without the raw error) for the caller to surface, never thrown.
 */
export async function syncPlanChangeToStripe(
  tenantId: string,
  from: PlanTier,
  to: PlanTier,
  stripe: StripeLike = getStripe()
): Promise<PlanChangeSyncResult> {
  const rule = planChangeRule(from, to);
  if (rule.timing === "none") return { synced: false, reason: "no_change" };
  return syncTenantPriceToStripe(tenantId, rule.timing === "immediate" ? "upgrade" : "relock", stripe);
}

/**
 * Pushes the tenant's CURRENT effective price (incl. a custom price override set/cleared by an admin) to its platform Stripe
 * subscription. Same best-effort contract as syncPlanChangeToStripe: never throws, returns the failure for the caller to surface.
 */
export async function syncTenantPriceToStripe(
  tenantId: string,
  mode: "upgrade" | "relock",
  stripe: StripeLike = getStripe()
): Promise<PlanChangeSyncResult> {
  const t = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { plan: true, stripeSubscriptionId: true, priceLockedAt: true, lockedPriceMinor: true, customPriceOverride: true },
  });
  if (!t?.stripeSubscriptionId) return { synced: false, reason: "no_subscription" };
  const plan = await prisma.plan.findUnique({ where: { tier: t.plan }, select: { listPrice: true } });
  if (!plan) return { synced: false, reason: "no_plan" };
  const price = effectivePrice(
    { plan: t.plan, priceLockedAt: t.priceLockedAt, lockedPriceMinor: t.lockedPriceMinor, customPriceOverrideMajor: t.customPriceOverride === null ? null : Number(t.customPriceOverride) },
    Math.round(Number(plan.listPrice) * 100),
    new Date()
  );
  try {
    await updateSubscriptionPrice(stripe, t.stripeSubscriptionId, price.amountMinor, t.plan, mode);
    return { synced: true, mode, priceMinor: price.amountMinor };
  } catch (err) {
    console.error("[plan-change] stripe subscription sync failed:", errSummary(err));
    return { synced: false, reason: "stripe_error", mode, priceMinor: price.amountMinor };
  }
}
