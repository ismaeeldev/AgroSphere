import type Stripe from "stripe";
import { inngest } from "@/lib/inngest/client";
import { withPlatformContext } from "@/lib/auth-db";
import { routeStripeWebhookEvent } from "@/lib/stripe/webhook-router";
import { STRIPE_WEBHOOK_EVENT_NAME } from "@/lib/stripe/webhook";

// Module 8.3 (SRS 5.3) — consumes stripe/webhook.received.v1, routes, then stamps processedAt.
export const processStripeWebhook = inngest.createFunction(
  {
    id: "process-stripe-webhook",
    name: "Stripe webhook — route event",
    triggers: [{ event: STRIPE_WEBHOOK_EVENT_NAME }],
    retries: 4,
    // Retries exhausted: surface to staff. processedAt stays null on the row.
    // TODO Module 14.2: route through Sentry.captureException once Sentry is initialized.
    onFailure: async ({ event, error }) => {
      const original = (event.data as { event?: { data?: { eventId?: string; type?: string } } }).event?.data;
      console.error(
        `[stripe-webhook] PROCESSING FAILED permanently eventId=${original?.eventId} type=${original?.type}:`,
        error
      );
    },
  },
  async ({ event, step }) => {
    const data = event.data as { eventId: string; type: string; event: Stripe.Event };
    const handled = await step.run("route", () => routeStripeWebhookEvent(data.event));
    await step.run("mark-processed", () =>
      withPlatformContext((tx) =>
        tx.stripeWebhookEvent.updateMany({ where: { id: data.eventId }, data: { processedAt: new Date() } })
      )
    );
    return { eventId: data.eventId, type: data.type, handled };
  }
);
