import Stripe from "stripe";
import { Prisma } from "@prisma/client";
import { withPlatformContext } from "@/lib/auth-db";
import { inngest } from "@/lib/inngest/client";

// Module 8.3 (SRS 5.2.4 / 5.3 / 5.1.10). Receive-side of the single shared Stripe webhook:
// verify signature -> insert-first dedup -> enqueue -> ack. NO business logic runs here.
//
// Authentication is the Stripe signature over the RAW body (not CSRF — a server-to-server call has
// no Origin). The route is excluded from proxy.ts's matcher (`api/webhooks`) and is never wrapped
// in withCsrfCheck.
//
// RLS: StripeWebhookEvent is tenant-RLS'd with a nullable tenantId. One endpoint serves every
// tenant and has no tenant context, so rows are written with tenantId NULL inside
// withPlatformContext (the template's platform escape). The table has no tenant-readable surface.

export const STRIPE_WEBHOOK_EVENT_NAME = "stripe/webhook.received.v1";

export type WebhookOutcome =
  | { status: 200; result: "enqueued" | "duplicate" }
  | { status: 400; error: string }
  | { status: 500; error: string };

export interface WebhookDeps {
  webhookSecret?: string;
  /** Signing secret of the separate "Connected accounts" endpoint (optional). */
  connectWebhookSecret?: string;
  /** Inserts the dedup row. Resolves true if new, false on unique-constraint violation. */
  insertEvent: (event: Stripe.Event) => Promise<boolean>;
  deleteEvent: (id: string) => Promise<void>;
  enqueue: (event: Stripe.Event) => Promise<void>;
}

export const defaultDeps: WebhookDeps = {
  insertEvent: async (event) => {
    try {
      // The INSERT is the one and only dedup check (no SELECT-then-INSERT): the PK on `id` makes it
      // atomic under concurrent delivery.
      await withPlatformContext((tx) =>
        tx.stripeWebhookEvent.create({
          data: { id: event.id, type: event.type, payload: event as unknown as Prisma.InputJsonValue },
        })
      );
      return true;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return false;
      throw err;
    }
  },
  deleteEvent: async (id) => {
    await withPlatformContext((tx) => tx.stripeWebhookEvent.deleteMany({ where: { id } }));
  },
  enqueue: async (event) => {
    await inngest.send({
      // Inngest also dedups on event id — a second layer behind the table.
      id: `stripe-webhook:${event.id}`,
      name: STRIPE_WEBHOOK_EVENT_NAME,
      data: { eventId: event.id, type: event.type, event },
    });
  },
};

export async function receiveStripeWebhook(
  rawBody: string,
  signature: string | null,
  deps: WebhookDeps = defaultDeps
): Promise<WebhookOutcome> {
  // Stripe signs a "your account" endpoint and a "Connected accounts" endpoint with DIFFERENT
  // secrets, and account.updated / account.application.deauthorized are connected-account events,
  // so a second optional secret is accepted (audit M8-A1). Platform secret is tried first.
  const secrets = [
    deps.webhookSecret ?? process.env.STRIPE_WEBHOOK_SECRET,
    deps.connectWebhookSecret ?? process.env.STRIPE_CONNECT_WEBHOOK_SECRET,
  ].filter((s): s is string => typeof s === "string" && s.length > 0);
  if (secrets.length === 0) {
    console.error("[stripe-webhook] STRIPE_WEBHOOK_SECRET is not set — cannot verify deliveries.");
    return { status: 500, error: "webhook_not_configured" };
  }
  if (!signature) return { status: 400, error: "missing_signature" };

  let event: Stripe.Event | null = null;
  for (const secret of secrets) {
    try {
      event = Stripe.webhooks.constructEvent(rawBody, signature, secret);
      break;
    } catch {
      // try the next secret
    }
  }
  if (!event) {
    // Reject BEFORE any dedup/DB work.
    return { status: 400, error: "invalid_signature" };
  }

  // Validly signed but structurally not a Stripe event (no id/type): answer 400 instead of letting
  // the dedup insert throw an unhandled 500 (Stripe would retry it forever).
  if (typeof event?.id !== "string" || !event.id || typeof event.type !== "string" || !event.type) {
    return { status: 400, error: "malformed_event" };
  }

  let isNew: boolean;
  try {
    isNew = await deps.insertEvent(event);
  } catch (err) {
    console.error(`[stripe-webhook] dedup insert failed for ${event.id} (${event.type}):`, err);
    return { status: 500, error: "dedup_failed" };
  }
  if (!isNew) return { status: 200, result: "duplicate" }; // terminal: never falls through to enqueue

  try {
    await deps.enqueue(event);
  } catch (err) {
    // The row now exists, so Stripe's retry would be deduped and the event silently lost. Remove it
    // and answer 500 so Stripe redelivers.
    console.error(`[stripe-webhook] enqueue failed for ${event.id} (${event.type}):`, err);
    try {
      await deps.deleteEvent(event.id);
    } catch (delErr) {
      console.error(`[stripe-webhook] could not roll back dedup row ${event.id}:`, delErr);
    }
    return { status: 500, error: "enqueue_failed" };
  }
  return { status: 200, result: "enqueued" };
}
