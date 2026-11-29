import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { getStripe } from "@/lib/stripe/client";
import { withTimeout } from "@/lib/ai/resilience/timeout";

// B-07 (decision U-2): a tenant in its 30-day deletion window is not billed. Soft delete PAUSES invoice collection on the platform
// subscription (pause_collection: void, so no invoices are created and nothing accrues); restore resumes it; hard delete cancels it.
// Idempotent in both directions. The nightly deletion sweep re-applies the pause for any soft-deleted tenant whose pause failed at
// delete time (fail-safe toward NOT billing a deleted store), and restore reports a failed resume instead of hiding it.
export type BillingStripe = Pick<Stripe, "subscriptions">;
const T = 15_000;

export async function setSubscriptionPaused(stripe: BillingStripe, subscriptionId: string, paused: boolean): Promise<"changed" | "unchanged" | "missing"> {
  let sub: Stripe.Subscription;
  try {
    sub = await withTimeout(() => stripe.subscriptions.retrieve(subscriptionId), T, { vendor: "stripe" });
  } catch (err) {
    if ((err as { code?: string })?.code === "resource_missing") return "missing";
    throw err;
  }
  if (sub.status === "canceled") return "missing";
  if (Boolean(sub.pause_collection) === paused) return "unchanged";
  await withTimeout(
    () => stripe.subscriptions.update(subscriptionId, { pause_collection: paused ? { behavior: "void" } : ("" as unknown as null) }, { idempotencyKey: `delpause:${subscriptionId}:${paused ? "on" : "off"}:${sub.latest_invoice ?? "x"}` }),
    T,
    { vendor: "stripe" }
  );
  return "changed";
}

export async function setTenantBillingPaused(tenantId: string, paused: boolean, stripe: BillingStripe = getStripe()): Promise<"changed" | "unchanged" | "missing" | "no_subscription"> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { stripeSubscriptionId: true } });
  if (!t?.stripeSubscriptionId) return "no_subscription";
  return setSubscriptionPaused(stripe, t.stripeSubscriptionId, paused);
}
