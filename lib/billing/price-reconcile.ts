import type { PlanTier } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { effectivePrice } from "./pricing";
import { errSummary } from "@/lib/stripe/err-summary";

// B-09: safety net for every "DB committed, Stripe sync best-effort" path (admin plan change, custom-price override set/cleared, list price
// change, grandfather re-lock). A failed Stripe update used to leave the subscription on the wrong price until someone noticed. This daily
// job recomputes each subscribed tenant's EFFECTIVE price and pushes it when Stripe differs; updateSubscriptionPrice is a no-op when the
// subscription already bills that amount (so a run with no drift performs only reads). Drift is corrected with no proration (mode "relock"):
// a missed upgrade is not charged retroactively.
// F-3903: the job walks EVERY subscribed tenant in id order, one bounded batch at a time. The Inngest wrapper calls runPriceReconcile
// once per batch (a separate step each, so no single step runs past the 300 s route limit) and follows nextCursor until it is null.
// The old fixed 500 cap with no cursor left tenant 501+ unrepaired forever.
export const RECONCILE_BATCH_SIZE = 100;

export interface ReconcileDeps {
  now: () => Date;
  updatePrice: (subscriptionId: string, amountMinor: number, plan: PlanTier) => Promise<void>;
}

export async function runPriceReconcile(
  deps: ReconcileDeps,
  opts: { afterId?: string | null; batchSize?: number } = {}
): Promise<{ checked: number; failed: number; nextCursor: string | null }> {
  const now = deps.now();
  const batchSize = opts.batchSize ?? RECONCILE_BATCH_SIZE;
  const tenants = await prisma.tenant.findMany({
    where: { stripeSubscriptionId: { not: null }, status: { in: ["active", "suspended"] }, deletedAt: null, isDemo: false, ...(opts.afterId ? { id: { gt: opts.afterId } } : {}) },
    select: { id: true, plan: true, pendingPlan: true, stripeSubscriptionId: true, priceLockedAt: true, lockedPriceMinor: true, customPriceOverride: true },
    orderBy: { id: "asc" },
    take: batchSize,
  });
  const nextCursor = tenants.length === batchSize ? tenants[tenants.length - 1].id : null;
  const plans = new Map((await prisma.plan.findMany({ select: { tier: true, listPrice: true } })).map((p) => [p.tier, Math.round(Number(p.listPrice) * 100)]));
  let failed = 0;
  let checked = 0;
  for (const t of tenants) {
    // PAY-4: a scheduled downgrade already moved Stripe to the TARGET price (requestPlanChange "relock"); Tenant.plan stays on the higher tier until
    // period end. Pricing from t.plan pushed the higher price back and overbilled the next invoice, so price from the plan the tenant will be on.
    const billedTier = t.pendingPlan ?? t.plan;
    const list = plans.get(billedTier);
    if (list === undefined || !t.stripeSubscriptionId) continue;
    checked += 1;
    const price = effectivePrice(
      { plan: billedTier, priceLockedAt: t.priceLockedAt, lockedPriceMinor: t.lockedPriceMinor, customPriceOverrideMajor: t.customPriceOverride === null ? null : Number(t.customPriceOverride) },
      list,
      now
    );
    try {
      await deps.updatePrice(t.stripeSubscriptionId, price.amountMinor, billedTier);
    } catch (err) {
      failed += 1;
      console.error("[price-reconcile] failed for", t.id, errSummary(err));
    }
  }
  return { checked, failed, nextCursor };
}
