import type Stripe from "stripe";
import { withPlatformContext } from "@/lib/auth-db";
import { suspendTenant } from "@/lib/tenant-lifecycle";
import { sendSubscriptionEndedNotice, type SubscriptionEndedParams } from "@/lib/notifications/platform-billing";
import { schemeFor, rootDomain } from "@/lib/tenant-host";

export interface SubscriptionDeletedDeps {
  /** F-3905: the owner notice. Best effort: a failed send never fails the webhook (Stripe would only retry it). */
  notify?: (p: SubscriptionEndedParams) => Promise<void>;
}

// B-08 (U-1) + SD-102: `customer.subscription.deleted` on the PLATFORM account. A subscription that ended (owner cancel at period end,
// Stripe dashboard cancel, dunning exhausted) used to leave the tenant ACTIVE and unbilled forever. Now an active tenant whose live
// subscription disappeared is suspended with reason billing (recovery = owner override with a reason, or a new subscription's payment).
// A cancel the owner scheduled (cancelAtPeriodEnd) is recorded as such in the suspension detail. The ended subscription id is cleared so the
// owner can start a new one (Checkout) and a replay of this event finds nothing to do. Pending downgrade / cancel flags reset.
// Ignored: cancellations WE perform for deleted tenants (hard-delete job), demo tenants, unknown subscriptions, Connect events.
export async function handleSubscriptionDeleted(event: Stripe.Event, deps: SubscriptionDeletedDeps = { notify: sendSubscriptionEndedNotice }): Promise<void> {
  if (event.account) return; // Connect-account event, not the platform subscription
  const sub = event.data.object as { id?: string };
  if (!sub?.id) return;
  const t = await withPlatformContext((tx) =>
    tx.tenant.findFirst({ where: { stripeSubscriptionId: sub.id }, select: { id: true, status: true, deletedAt: true, hardDeletedAt: true, isDemo: true, cancelAtPeriodEnd: true, name: true, subdomain: true, ownerEmail: true } })
  );
  if (!t || t.isDemo || t.deletedAt !== null || t.hardDeletedAt !== null) return;
  if (t.status === "active") {
    const owner = t.cancelAtPeriodEnd;
    await suspendTenant(t.id, "billing", owner ? "Subscription cancelled by the owner at period end" : "Platform subscription was cancelled in Stripe", {
      id: null,
      name: owner ? "system:owner-cancellation" : "system:subscription-deleted",
    });
    if (t.ownerEmail && deps.notify) {
      const root = rootDomain();
      const billingUrl = `${schemeFor(root)}://${t.subdomain}.${root}/dashboard/billing`;
      await deps.notify({ to: t.ownerEmail, tenantName: t.name, billingUrl, cancelledByOwner: owner }).catch((err: unknown) => console.error("[subscription-deleted] owner notice failed:", err instanceof Error ? err.name : "error"));
    }
  }
  await withPlatformContext((tx) =>
    tx.tenant.updateMany({
      where: { id: t.id, stripeSubscriptionId: sub.id },
      data: { stripeSubscriptionId: null, subscriptionStatus: "canceled", cancelAtPeriodEnd: false, pendingPlan: null, pendingPlanAcknowledgedOverQuota: false },
    })
  );
}
