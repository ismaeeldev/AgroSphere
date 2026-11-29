import { logErr, payLog } from "@/lib/payments/log-err";
import Stripe from "stripe";
import { Prisma } from "@prisma/client";
import { withPlatformContext } from "@/lib/auth-db";
import { inngest } from "@/lib/inngest/client";
import { redactEvent } from "@/lib/stripe/webhook-guards";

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
  | { status: 200; result: "enqueued" | "duplicate" | "re-enqueued" | "ignored" }
  | { status: 400; error: string }
  | { status: 500; error: string };

/**
 * Event-type allowlist (audit M8-3 B8): anything else is acked 200 "ignored" without being stored.
 * Must equal the keys of stripeEventHandlers (lib/stripe/webhook-router.ts) - a test enforces it.
 */
export const ACCEPTED_EVENT_TYPES: readonly string[] = [
  "account.updated",
  "account.application.deauthorized",
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.updated",
  "charge.dispute.closed",
  "refund.updated",
  "refund.failed",
  "payout.failed", // F-3914: a store's payout failed: recorded as an alert
  "charge.refund.updated",
  "invoice.payment_failed",
  "invoice.payment_succeeded",
  "invoice.voided",
  "invoice.marked_uncollectible",
  "invoice.deleted",
  "customer.subscription.updated", // SD-102: mirror status/period end, apply scheduled downgrade
  "customer.subscription.deleted", // B-08 (U-1): has a handler in the router; without it here the receiver acked it "ignored" and the handler never ran
];

/** A stored-but-unprocessed event older than this is assumed to have lost its enqueue (crash) and is re-enqueued on redelivery. */
export const REENQUEUE_AFTER_MS = 2 * 60_000;
const REENQUEUE_BUCKET_MS = 5 * 60_000;

/** live key -> true, test key -> false, unknown -> null (guard disabled). */
export function expectedLivemodeFromEnv(): boolean | null {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (key.startsWith("sk_live_") || key.startsWith("rk_live_")) return true;
  if (key.startsWith("sk_test_") || key.startsWith("rk_test_")) return false;
  return null;
}

export interface StoredEventState {
  processedAt: Date | null;
  receivedAt: Date;
}

export interface WebhookDeps {
  webhookSecret?: string;
  /** Signing secret of the separate "Connected accounts" endpoint (optional). */
  connectWebhookSecret?: string;
  /** Override of the livemode the deployment expects; undefined = derive from STRIPE_SECRET_KEY, null = off. */
  expectedLivemode?: boolean | null;
  now?: () => Date;
  /** Inserts the dedup row. Resolves true if new, false on unique-constraint violation. */
  insertEvent: (event: Stripe.Event) => Promise<boolean>;
  deleteEvent: (id: string) => Promise<void>;
  /** State of an already-stored event (null if it vanished meanwhile). */
  findEvent: (id: string) => Promise<StoredEventState | null>;
  /** retryKey != undefined = a re-enqueue of a stored event (distinct Inngest id so the 24h id-dedup does not swallow it). */
  enqueue: (event: Stripe.Event, retryKey?: string) => Promise<void>;
}

export const defaultDeps: WebhookDeps = {
  insertEvent: async (event) => {
    try {
      // The INSERT is the one and only dedup check (no SELECT-then-INSERT): the PK on `id` makes it
      // atomic under concurrent delivery. The stored payload is PII-redacted (audit B7).
      await withPlatformContext((tx) =>
        tx.stripeWebhookEvent.create({
          data: { id: event.id, type: event.type, payload: redactEvent(event) as unknown as Prisma.InputJsonValue },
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
  findEvent: async (id) =>
    withPlatformContext((tx) =>
      tx.stripeWebhookEvent.findUnique({ where: { id }, select: { processedAt: true, receivedAt: true } })
    ),
  enqueue: async (event, retryKey) => {
    await inngest.send({
      // Inngest also dedups on event id — a second layer behind the table.
      id: retryKey ? `stripe-webhook:${event.id}:${retryKey}` : `stripe-webhook:${event.id}`,
      name: STRIPE_WEBHOOK_EVENT_NAME,
      data: { eventId: event.id, type: event.type, event: redactEvent(event) },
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
    payLog.error("[stripe-webhook] STRIPE_WEBHOOK_SECRET is not set — cannot verify deliveries.");
    return { status: 500, error: "webhook_not_configured" };
  }
  if (!signature) return { status: 400, error: "missing_signature" };
  // Stripe's library only rejects OLD timestamps; a signed header dated in the future would otherwise
  // stay replayable far beyond the tolerance window. Allow 5 minutes of clock skew.
  const tsMatch = /(?:^|,)\s*t=(\d{1,12})(?=,|$)/.exec(signature);
  if (tsMatch && Number(tsMatch[1]) > Math.floor(Date.now() / 1000) + 300) {
    return { status: 400, error: "invalid_signature" };
  }

  let event: Stripe.Event | null = null;
  for (const secret of secrets) {
    try {
      event = Stripe.webhooks.constructEvent(rawBody, signature, secret, 300);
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

  // Allowlist + livemode guard (audit B8). Both ack 200 so Stripe does not retry, and store nothing.
  if (!ACCEPTED_EVENT_TYPES.includes(event.type)) return { status: 200, result: "ignored" };
  const expectedLive = deps.expectedLivemode === undefined ? expectedLivemodeFromEnv() : deps.expectedLivemode;
  if (expectedLive !== null && typeof event.livemode === "boolean" && event.livemode !== expectedLive) {
    payLog.warn(`[stripe-webhook] ${event.id} (${event.type}): livemode=${event.livemode} does not match this deployment - ignored.`);
    return { status: 200, result: "ignored" };
  }

  let isNew: boolean;
  try {
    isNew = await deps.insertEvent(event);
  } catch (err) {
    logErr(`[stripe-webhook] dedup insert failed for ${event.id} (${event.type}):`, err);
    return { status: 500, error: "dedup_failed" };
  }
  if (!isNew) {
    // Crash safety (audit B5): the row is inserted BEFORE enqueue, so a process that died in between
    // left a stored-but-never-enqueued event whose redelivery would be swallowed. A duplicate whose
    // row is still unprocessed after REENQUEUE_AFTER_MS is therefore enqueued again (handlers are
    // idempotent); a processed or very recent one is a true duplicate. Terminal: no fall-through.
    try {
      const nowMs = (deps.now?.() ?? new Date()).getTime();
      const row = await deps.findEvent(event.id);
      if (row && row.processedAt === null && nowMs - row.receivedAt.getTime() > REENQUEUE_AFTER_MS) {
        await deps.enqueue(event, `r${Math.floor(nowMs / REENQUEUE_BUCKET_MS)}`);
        return { status: 200, result: "re-enqueued" };
      }
    } catch (err) {
      logErr(`[stripe-webhook] duplicate re-enqueue check failed for ${event.id}:`, err);
      return { status: 500, error: "enqueue_failed" };
    }
    return { status: 200, result: "duplicate" };
  }

  try {
    await deps.enqueue(event);
  } catch (err) {
    // The row now exists, so Stripe's retry would be deduped and the event silently lost. Remove it
    // and answer 500 so Stripe redelivers.
    logErr(`[stripe-webhook] enqueue failed for ${event.id} (${event.type}):`, err);
    try {
      await deps.deleteEvent(event.id);
    } catch (delErr) {
      logErr(`[stripe-webhook] could not roll back dedup row ${event.id}:`, delErr);
    }
    return { status: 500, error: "enqueue_failed" };
  }
  return { status: 200, result: "enqueued" };
}
