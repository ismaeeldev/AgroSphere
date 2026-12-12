import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { applyPendingPlanChange, periodEndOf } from "@/lib/billing/self-service";
import { getStripe } from "@/lib/stripe/client";
import { EventParkedError } from "@/lib/stripe/webhook-guards";

// SD-102: `customer.subscription.updated` on the PLATFORM account. Mirrors Stripe's view onto the tenant (status for dunning display,
// cancel_at_period_end, current period end) and applies a scheduled downgrade when the billing period rolled over.
// Idempotent and order-tolerant: the period end only ever moves forward, a replay is a no-op, Connect-account events are ignored.
// PAY-8: (a) the LIVE subscription wins over the event payload, so out-of-order / retried events cannot leave a stale status (past_due after active);
// (b) an update that arrives before checkout stored Tenant.stripeSubscriptionId is parked (retried), not acked and lost.
type SubLike = { id?: string; status?: string; cancel_at_period_end?: boolean; customer?: unknown; current_period_end?: number; items?: unknown };
export interface SubscriptionUpdatedDeps {
  retrieve: (subscriptionId: string) => Promise<SubLike>;
}
const defaultDeps: SubscriptionUpdatedDeps = { retrieve: (id) => getStripe().subscriptions.retrieve(id) as unknown as Promise<SubLike> };

export async function handleSubscriptionUpdated(event: Stripe.Event, deps: SubscriptionUpdatedDeps = defaultDeps): Promise<void> {
  if (event.account) return;
  const payload = event.data.object as SubLike;
  if (!payload?.id) return;
  const t = await prisma.tenant.findFirst({ where: { stripeSubscriptionId: payload.id }, select: { id: true, currentPeriodEnd: true, pendingPlan: true, isDemo: true } });
  if (!t) {
    const customerId = typeof payload.customer === "string" ? payload.customer : (payload.customer as { id?: string } | null | undefined)?.id;
    const owner = customerId ? await prisma.tenant.findFirst({ where: { stripeCustomerId: customerId }, select: { id: true, isDemo: true, stripeSubscriptionId: true } }) : null;
    // Park ONLY while checkout has not stored a subscription id yet. A tenant that already holds a (newer) subscription id means this event is for an OLD
    // subscription: ack it instead of retrying until the budget runs out.
    if (owner && !owner.isDemo && owner.stripeSubscriptionId === null) throw new EventParkedError(`subscription ${payload.id} belongs to tenant ${owner.id} whose checkout has not stored it yet`);
    return;
  }
  if (t.isDemo) return;
  let sub: SubLike = payload;
  try {
    const live = await deps.retrieve(payload.id);
    if (live && live.id === payload.id) sub = live;
  } catch {
    /* live read failed: fall back to the event payload (the previous behaviour) */
  }
  const end = periodEndOf(sub);
  const rolled = !!end && !!t.currentPeriodEnd && end.getTime() > t.currentPeriodEnd.getTime();
  await prisma.tenant.updateMany({
    where: { id: t.id, stripeSubscriptionId: sub.id },
    data: {
      subscriptionStatus: sub.status ?? null,
      cancelAtPeriodEnd: sub.cancel_at_period_end === true,
      ...(end && (!t.currentPeriodEnd || end.getTime() >= t.currentPeriodEnd.getTime()) ? { currentPeriodEnd: end } : {}),
    },
  });
  if (t.pendingPlan && rolled) await applyPendingPlanChange(t.id);
}
