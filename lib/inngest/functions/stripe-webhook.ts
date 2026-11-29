import type Stripe from "stripe";
import { logger } from "@/lib/logger";
import { inngest } from "@/lib/inngest/client";
import { withPlatformContext } from "@/lib/auth-db";
import { routeStripeWebhookEvent } from "@/lib/stripe/webhook-router";
import { STRIPE_WEBHOOK_EVENT_NAME } from "@/lib/stripe/webhook";
import { recordWebhookAlert, WEBHOOK_ALERT_ACTIONS } from "@/lib/stripe/webhook-guards";

// Module 8.3 (SRS 5.3) — consumes stripe/webhook.received.v1, routes, then stamps processedAt.
//
// An event that cannot be applied yet (refund/dispute before its order is matched - EventParkedError)
// simply throws: Inngest retries it with backoff, processedAt stays NULL, and once retries are
// exhausted onFailure writes a durable alert. The stored event stays in StripeWebhookEvent, so the
// reconciliation sweep (lib/reconciliation/sweep.ts, replayUnmatchedEvents) can still apply it later,
// and a Stripe redelivery of a stored-but-unprocessed event is re-enqueued (lib/stripe/webhook.ts).

/** Extracts {eventId,type} from the Inngest failure event: the ORIGINAL event nests under data.event. */
export function originalWebhookData(failureEventData: unknown): { eventId?: string; type?: string } {
  const d = failureEventData as { event?: { data?: { eventId?: string; type?: string } } } | null;
  return d?.event?.data ?? {};
}

export const processStripeWebhook = inngest.createFunction(
  {
    id: "process-stripe-webhook",
    name: "Stripe webhook — route event",
    triggers: [{ event: STRIPE_WEBHOOK_EVENT_NAME }],
    retries: 4,
    // Retries exhausted: processedAt stays null on the row; leave a durable, staff-visible AuditLog row.
    // Reported via the structured logger below and the durable AuditLog alert (Sentry picks up logged errors via 14.2 reportError).
    onFailure: async ({ event, error }) => {
      const original = originalWebhookData(event.data);
      logger.error("stripe_webhook_failed_permanently", { eventId: original.eventId, type: original.type, error });
      await recordWebhookAlert({
        tenantId: null,
        action: WEBHOOK_ALERT_ACTIONS.PROCESSING_FAILED,
        targetType: "StripeEvent",
        targetId: original.eventId ?? null,
        metadata: { eventType: original.type ?? null, error: String(error?.message ?? error).slice(0, 300) },
      });
    },
  },
  async ({ event, step }) => {
    // The queue payload is NOT trusted: anyone holding the Inngest event key could forge a payment event.
    // Route only the row our signature-verified receiver stored, looked up by id (data.event is ignored).
    const data = event.data as { eventId: string; type: string };
    const handled = await step.run("route", async () => {
      const row = await withPlatformContext((tx) =>
        tx.stripeWebhookEvent.findUnique({ where: { id: data.eventId }, select: { payload: true } })
      );
      if (!row?.payload) {
        // F-3913: a missing row must not be stamped processed. Throwing retries the run and, once exhausted, onFailure
        // writes the durable alert; the mark-processed step below is never reached for this event.
        logger.warn("stripe_webhook_stored_event_missing", { eventId: data.eventId });
        throw new Error(`stripe_webhook_stored_event_missing:${data.eventId}`);
      }
      return routeStripeWebhookEvent(row.payload as unknown as Stripe.Event);
    });
    await step.run("mark-processed", () =>
      withPlatformContext((tx) =>
        tx.stripeWebhookEvent.updateMany({ where: { id: data.eventId }, data: { processedAt: new Date() } })
      )
    );
    return { eventId: data.eventId, type: data.type, handled };
  }
);
