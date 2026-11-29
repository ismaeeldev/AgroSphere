import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { withPlatformContext } from "@/lib/auth-db";
import { getStripe } from "@/lib/stripe/client";
import { effectivePrice } from "./pricing";
import { ensureProduct, ensureStripeCustomer } from "./stripe-subscription";

// SD-101 (A-001): platform income is the tenant's monthly subscription. Approval creates the Stripe Customer
// (ensureStripeCustomer) and the owner starts the subscription from /dashboard/billing through Stripe Checkout (mode=subscription,
// card collected by Stripe, never by us). The subscription is created on the PLATFORM account (no stripeAccount option).
// `checkout.session.completed` (mode=subscription) then records Tenant.stripeSubscriptionId; invoice.* webhooks drive dunning.

/** Subscription states that mean "this customer is already subscribed" (a new Checkout would create a second paid subscription). */
const LIVE_SUBSCRIPTION_STATUSES = new Set(["active", "trialing", "past_due", "unpaid", "incomplete"]);

/** F-118: the id of a live subscription in a Stripe list, or null. Pure (tested). */
export function pickLiveSubscription(list: { id: string; status: string }[]): string | null {
  return list.find((s) => LIVE_SUBSCRIPTION_STATUSES.has(s.status))?.id ?? null;
}

/**
 * F-119: ask Stripe whether this tenant's customer already has a live subscription and adopt it (first write wins). Called before a tenant is
 * suspended for having no subscription, so a missed webhook never suspends a paying tenant. Returns true when a subscription was adopted.
 */
export async function reconcileSubscriptionFromStripe(tenantId: string, stripe: Stripe = getStripe()): Promise<boolean> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { stripeCustomerId: true, stripeSubscriptionId: true } });
  if (!t) return false;
  if (t.stripeSubscriptionId) return true;
  if (!t.stripeCustomerId) return false;
  const list = await stripe.subscriptions.list({ customer: t.stripeCustomerId, status: "all", limit: 10 });
  const liveId = pickLiveSubscription(list.data);
  if (!liveId) return false;
  const r = await prisma.tenant.updateMany({ where: { id: tenantId, stripeSubscriptionId: null }, data: { stripeSubscriptionId: liveId, trialEndsAt: null, trialReminderSentAt: null } });
  if (r.count === 1) console.error(`[billing] adopted live subscription ${liveId} for tenant ${tenantId} from Stripe (webhook was missed)`);
  return true;
}

/**
 * F-117: Stripe Checkout accepts a subscription trial_end only if it is at least 48 hours away (and at most 2 years). Returns the unix timestamp to pass,
 * or undefined when the trial is over / too close to its end (the first invoice is then simply due at checkout). Pure.
 */
export function trialEndForCheckout(trialEndsAt: Date | null | undefined, now: Date = new Date()): number | undefined {
  if (!trialEndsAt) return undefined;
  const ms = trialEndsAt.getTime() - now.getTime();
  if (ms < 49 * 3_600_000 || ms > 700 * 86_400_000) return undefined;
  return Math.floor(trialEndsAt.getTime() / 1000);
}

/** Creates the Checkout Session URL for the tenant's subscription at its EFFECTIVE price. */
export async function createSubscriptionCheckoutUrl(tenantId: string, origin: string, stripe: Stripe = getStripe()): Promise<string | null> {
  const t = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, name: true, ownerEmail: true, plan: true, stripeCustomerId: true, stripeSubscriptionId: true, priceLockedAt: true, lockedPriceMinor: true, customPriceOverride: true, trialEndsAt: true },
  });
  if (!t || t.stripeSubscriptionId) return null;
  const plan = await prisma.plan.findUnique({ where: { tier: t.plan }, select: { listPrice: true } });
  if (!plan) return null;
  const price = effectivePrice(
    { plan: t.plan, priceLockedAt: t.priceLockedAt, lockedPriceMinor: t.lockedPriceMinor, customPriceOverrideMajor: t.customPriceOverride === null ? null : Number(t.customPriceOverride) },
    Math.round(Number(plan.listPrice) * 100),
    new Date()
  );
  if (price.amountMinor <= 0) return null;
  const customerId = await ensureStripeCustomer(stripe, t);
  // F-118: if Stripe already has a live subscription for this customer (paid, webhook not landed yet), never open a second Checkout:
  // adopt the existing one (first write wins) and send the owner back to billing.
  const existing = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 10 });
  const liveId = pickLiveSubscription(existing.data);
  if (liveId) {
    await prisma.tenant.updateMany({ where: { id: t.id, stripeSubscriptionId: null }, data: { stripeSubscriptionId: liveId, trialEndsAt: null, trialReminderSentAt: null } });
    return null;
  }
  const productId = await ensureProduct(stripe, t.plan);
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: price.amountMinor, recurring: { interval: "month" }, product: productId } }],
    // F-117: subscribing early must not forfeit the remaining trial: the first charge is made when the trial would have ended.
    subscription_data: { metadata: { tenantId: t.id }, ...(trialEndForCheckout(t.trialEndsAt) ? { trial_end: trialEndForCheckout(t.trialEndsAt) } : {}) },
    metadata: { tenantId: t.id, kind: "platform_subscription" },
    success_url: `${origin}/dashboard/billing?subscribed=1`,
    cancel_url: `${origin}/dashboard/billing?subscribed=0`,
  }, { idempotencyKey: `sub-checkout:${t.id}:${t.plan}:${price.amountMinor}` }); // F-118: repeat clicks reuse one open session
  return session.url;
}

/** Webhook half: a completed subscription-mode Checkout Session stores the subscription id on the tenant (idempotent, first write wins). */
export async function handleSubscriptionCheckoutCompleted(event: Stripe.Event): Promise<void> {
  if (event.account) return; // Connect-account event
  const s = event.data.object as { id: string; mode?: string; customer?: string | { id: string } | null; subscription?: string | { id: string } | null; metadata?: Record<string, string> | null };
  const subId = typeof s.subscription === "string" ? s.subscription : s.subscription?.id;
  const customerId = typeof s.customer === "string" ? s.customer : s.customer?.id;
  const tenantId = s.metadata?.tenantId;
  if (!subId || !tenantId) return;
  await withPlatformContext(async (tx) => {
    const t = await tx.tenant.findUnique({ where: { id: tenantId }, select: { stripeCustomerId: true } });
    if (!t || (t.stripeCustomerId && customerId && t.stripeCustomerId !== customerId)) return; // customer mismatch: never attach
    const stored = await tx.tenant.findUnique({ where: { id: tenantId }, select: { stripeSubscriptionId: true } });
    // F-118: a SECOND paid subscription for the same tenant (double click, two tabs) is cancelled so the owner is never billed twice.
    // The duplicate's first payment is refunded by staff (logged below); we never silently keep two subscriptions.
    if (stored?.stripeSubscriptionId && stored.stripeSubscriptionId !== subId) {
      console.error(`[billing] duplicate platform subscription ${subId} for tenant ${tenantId} (keeping ${stored.stripeSubscriptionId}); cancelling the duplicate - refund its first invoice`);
      await getStripe().subscriptions.cancel(subId, { invoice_now: false, prorate: false }).catch((err: unknown) => console.error(`[billing] could not cancel duplicate subscription ${subId}:`, (err as Error)?.message));
      return;
    }
    await tx.tenant.updateMany({ where: { id: tenantId, stripeSubscriptionId: null }, data: { stripeSubscriptionId: subId, trialEndsAt: null, trialReminderSentAt: null, ...(t.stripeCustomerId ? {} : { stripeCustomerId: customerId ?? null }) } });
  });
}
