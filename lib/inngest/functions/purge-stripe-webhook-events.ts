import { inngest } from "@/lib/inngest/client";
import { withPlatformContext } from "@/lib/auth-db";

export const STRIPE_WEBHOOK_RETENTION_DAYS = 30;

/** An event that is still unprocessed after this many days is stuck (a refund/dispute that never matched an order, a failing handler) and is reported. */
export const STRIPE_WEBHOOK_STUCK_DAYS = 7;

// F-3910: only PROCESSED events are purged. An unprocessed event (parked because its order never matched, or a handler that keeps failing) is
// the only replay source for that refund or dispute, so it is kept and reported instead of being deleted at 30 days.
export async function purgeExpiredStripeWebhookEventsNow(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - STRIPE_WEBHOOK_RETENTION_DAYS * 86_400_000);
  const { count } = await withPlatformContext((tx) =>
    tx.stripeWebhookEvent.deleteMany({ where: { receivedAt: { lt: cutoff }, processedAt: { not: null } } })
  );
  return count;
}

export async function countStuckStripeWebhookEvents(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - STRIPE_WEBHOOK_STUCK_DAYS * 86_400_000);
  return withPlatformContext((tx) => tx.stripeWebhookEvent.count({ where: { receivedAt: { lt: cutoff }, processedAt: null } }));
}

// Module 8.3 / SRS 5.2.4 + 5.15.1 — daily hard-delete of dedup rows older than 30 days.
export const purgeExpiredStripeWebhookEvents = inngest.createFunction(
  {
    id: "purge-expired-stripe-webhook-events",
    name: "Stripe webhook events — 30-day retention purge",
    triggers: [{ cron: "TZ=UTC 0 4 * * *" }],
    concurrency: { limit: 1 },
  },
  async ({ step }) => {
    const deleted = await step.run("purge", () => purgeExpiredStripeWebhookEventsNow());
    const stuck = await step.run("stuck", () => countStuckStripeWebhookEvents());
    if (stuck > 0) console.error(`[stripe-webhooks] ${stuck} event(s) unprocessed for more than ${STRIPE_WEBHOOK_STUCK_DAYS} days - a refund or dispute may not have been applied; investigate`);
    return { deleted, stuck };
  }
);
