import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { applyPendingPlanChange, periodEndOf } from "@/lib/billing/self-service";

// SD-102: `customer.subscription.updated` on the PLATFORM account. Mirrors Stripe's view onto the tenant (status for dunning display,
// cancel_at_period_end, current period end) and applies a scheduled downgrade when the billing period rolled over.
// Idempotent and order-tolerant: the period end only ever moves forward, a replay is a no-op, Connect-account events are ignored.
export async function handleSubscriptionUpdated(event: Stripe.Event): Promise<void> {
  if (event.account) return;
  const sub = event.data.object as { id?: string; status?: string; cancel_at_period_end?: boolean };
  if (!sub?.id) return;
  const t = await prisma.tenant.findFirst({ where: { stripeSubscriptionId: sub.id }, select: { id: true, currentPeriodEnd: true, pendingPlan: true, isDemo: true } });
  if (!t || t.isDemo) return;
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
