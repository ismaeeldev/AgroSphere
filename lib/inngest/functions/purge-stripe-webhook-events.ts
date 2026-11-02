import { inngest } from "@/lib/inngest/client";
import { withPlatformContext } from "@/lib/auth-db";

export const STRIPE_WEBHOOK_RETENTION_DAYS = 30;

export async function purgeExpiredStripeWebhookEventsNow(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - STRIPE_WEBHOOK_RETENTION_DAYS * 86_400_000);
  const { count } = await withPlatformContext((tx) =>
    tx.stripeWebhookEvent.deleteMany({ where: { receivedAt: { lt: cutoff } } })
  );
  return count;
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
    return { deleted };
  }
);
