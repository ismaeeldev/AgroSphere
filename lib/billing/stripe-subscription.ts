import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { withRetry } from "@/lib/ai/resilience/retry";
import { withTimeout } from "@/lib/ai/resilience/timeout";
import { idempotencyKey } from "@/lib/ai/resilience/idempotency";

// Module 13.1 - subscription billing on the PLATFORM's own Stripe account (Module 8.1 Connect separation).
//
// Separation guarantee: every call here goes through the platform client from lib/stripe/client.ts and passes NO `stripeAccount`
// option, so objects are created on the platform account, never on a tenant's connected account (those are only touched by the
// order-payment flow, whose money never reaches this module). Calls are wrapped in the shared resilience layer (withRetry +
// withTimeout) and carry deterministic idempotency keys so a retry/replay creates nothing twice.

export type StripeLike = Pick<Stripe, "customers" | "subscriptions" | "products">;

const CALL_TIMEOUT_MS = 15_000;
const call = <T>(fn: (signal: AbortSignal) => Promise<T>) =>
  withRetry(() => withTimeout(fn, CALL_TIMEOUT_MS, { vendor: "stripe" }), { maxAttempts: 3, vendor: "stripe" });

/** One Stripe Product per plan tier on the platform account, found by metadata (idempotency keys expire after 24h, so search first). */
export async function ensureProduct(stripe: StripeLike, planName: string): Promise<string> {
  const tag = planName.toLowerCase();
  const found = await call(() => stripe.products.search({ query: `metadata['agrosphere_plan']:'${tag}' AND active:'true'`, limit: 1 }));
  if (found.data[0]) return found.data[0].id;
  const created = await call(() =>
    stripe.products.create({ name: `AgroSphere ${planName}`, metadata: { agrosphere_plan: tag } }, { idempotencyKey: `prod:${idempotencyKey("plan-product", tag)}` })
  );
  return created.id;
}

export async function ensureStripeCustomer(stripe: StripeLike, t: { id: string; name: string; ownerEmail: string | null; stripeCustomerId: string | null }): Promise<string> {
  if (t.stripeCustomerId) return t.stripeCustomerId;
  const customer = await call(() =>
    stripe.customers.create(
      { name: t.name, email: t.ownerEmail ?? undefined, metadata: { tenantId: t.id } },
      { idempotencyKey: `cust:${idempotencyKey("tenant-customer", t.id)}` }
    )
  );
  // Conditional write: if a concurrent run won, keep its id (the idempotency key makes both runs return the same customer anyway).
  await prisma.tenant.updateMany({ where: { id: t.id, stripeCustomerId: null }, data: { stripeCustomerId: customer.id } });
  return customer.id;
}

/** DECISION (closing pass F, SRS 2.3.3/DEC-1): intentionally has NO production caller. Subscriptions are started by the owner through Stripe Checkout (lib/billing/subscription-checkout.ts); this helper exists for the Stripe TEST evidence script only. Creates (idempotently) the monthly subscription at the tenant's EFFECTIVE price (locked/grandfathered or list), in minor units. */
export async function ensureSubscription(
  stripe: StripeLike,
  t: { id: string; name: string; ownerEmail: string | null; stripeCustomerId: string | null; stripeSubscriptionId: string | null },
  priceMinor: number,
  planName: string,
  billingCycleAnchor?: Date
): Promise<{ customerId: string; subscriptionId: string }> {
  const customerId = await ensureStripeCustomer(stripe, t);
  if (t.stripeSubscriptionId) return { customerId, subscriptionId: t.stripeSubscriptionId };
  const productId = await ensureProduct(stripe, planName);
  const sub = await call(() =>
    stripe.subscriptions.create(
      {
        customer: customerId,
        items: [{ price_data: { currency: "usd", unit_amount: priceMinor, recurring: { interval: "month" }, product: productId } }],
        metadata: { tenantId: t.id },
        ...(billingCycleAnchor ? { billing_cycle_anchor: Math.floor(billingCycleAnchor.getTime() / 1000), proration_behavior: "none" as const } : {}),
      },
      { idempotencyKey: `sub:${idempotencyKey("tenant-subscription", t.id)}` }
    )
  );
  await prisma.tenant.updateMany({ where: { id: t.id, stripeSubscriptionId: null }, data: { stripeSubscriptionId: sub.id } });
  return { customerId, subscriptionId: sub.id };
}

/**
 * B-06: cancels a tenant's platform subscription immediately with no final invoice and no proration. Idempotent: an already-cancelled or
 * unknown subscription is success. Used when a deleted tenant's recovery window closes (hard delete).
 */
export async function cancelSubscriptionNow(stripe: StripeLike, subscriptionId: string): Promise<void> {
  try {
    // Not via call(): withRetry re-wraps vendor errors and would hide Stripe's resource_missing code; the nightly sweep is the retry.
    await withTimeout(() => stripe.subscriptions.cancel(subscriptionId, { invoice_now: false, prorate: false }), CALL_TIMEOUT_MS, { vendor: "stripe" });
  } catch (err) {
    const e = err as { code?: string; statusCode?: number };
    if (e?.code === "resource_missing" || e?.statusCode === 404) return;
    throw err;
  }
}

/** Moves an existing subscription to a new monthly price. Upgrades prorate now; downgrades/relocks apply from the next period. */
export async function updateSubscriptionPrice(
  stripe: StripeLike,
  subscriptionId: string,
  newMinor: number,
  planName: string,
  mode: "relock" | "upgrade"
): Promise<void> {
  const current = await call(() => stripe.subscriptions.retrieve(subscriptionId));
  const item = current.items.data[0];
  if (!item) throw new Error("subscription_has_no_item");
  // Already billing the target price (a replayed job / a retry after a lost response): nothing to do, and no second proration.
  if (item.price.unit_amount === newMinor) return;
  // A-001: Stripe keeps an idempotency key for 24h and replays the FIRST response for it WITHOUT executing the request. A key built only
  // from (subscription, target price, mode) therefore made an upgrade -> downgrade -> upgrade within a day a silent no-op (the
  // subscription stayed on the old price). Every executed update replaces the item's Price (price_data mints a new one), so keying on the
  // CURRENT price id gives each real transition its own key, while a retry of the same pending update (same current price) still replays.
  const key = `subprice:${idempotencyKey("sub-price", subscriptionId, item.price.id, newMinor, mode)}`;
  await call(() =>
    stripe.subscriptions.update(
      subscriptionId,
      {
        items: [
          { id: item.id, price_data: { currency: "usd", unit_amount: newMinor, recurring: { interval: "month" }, product: typeof item.price.product === "string" ? item.price.product : item.price.product.id } },
        ],
        proration_behavior: mode === "upgrade" ? "create_prorations" : "none",
      },
      { idempotencyKey: key }
    )
  );
  void planName;
}
