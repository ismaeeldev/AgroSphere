import { logErr, payLog } from "@/lib/payments/log-err";
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { withPlatformContext, withTenantContext } from "@/lib/auth-db";

// Module 8.3 hardening (audit M8-3 B1/B2/B6/B7). Pure-ish helpers around the webhook pipeline:
//   - redactEvent: strips customer PII before an event is stored / sent through Inngest (B7).
//   - preflightEvent: runs BEFORE a money-affecting handler. Refuses cross-tenant events
//     (event.account must equal the order tenant's connected account, B2), and PARKS (throws a
//     retryable error) a refund/dispute that arrives before its order can be matched or while the
//     order is still `pending` (B1) so Inngest retries it and the reconciliation sweep can still
//     replay the stored event.
//   - recordWebhookAlert: durable AuditLog row for silent acks of money-affecting failures (B6).

/** Thrown when an event cannot be applied yet. Retryable on purpose: the job is NOT marked processed. */
export class EventParkedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EventParkedError";
  }
}

export const WEBHOOK_ALERT_ACTIONS = {
  CROSS_TENANT: "stripe_webhook_cross_tenant_rejected",
  SESSION_MISMATCH: "stripe_webhook_session_mismatch",
  ORDER_NOT_FOUND: "stripe_webhook_order_not_found",
  UNPROCESSABLE: "stripe_webhook_unprocessable",
  AMOUNT_MISMATCH: "stripe_webhook_amount_mismatch",
  PROCESSING_FAILED: "stripe_webhook_processing_failed",
  REFUND_FAILED: "stripe_webhook_refund_failed",
  PAYOUT_FAILED: "stripe_webhook_payout_failed", // F-3914
} as const;

// ---- B7: PII minimisation ----------------------------------------------------------------------
const PII_KEYS = new Set([
  "customer_details",
  "shipping_details",
  "shipping",
  "customer_email",
  "receipt_email",
  "billing_details",
  "collected_information",
  "customer_shipping",
  "customer_name",
  "customer_phone",
  "customer_address",
]);

/** Returns a deep copy of `event` with customer PII keys removed from data.object (and nested objects). */
export function redactEvent<T extends Stripe.Event>(event: T): T {
  const strip = (v: unknown, depth: number): unknown => {
    if (depth > 6 || v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map((x) => strip(x, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (PII_KEYS.has(k)) continue;
      out[k] = strip(val, depth + 1);
    }
    return out;
  };
  return { ...event, data: strip(event.data, 0) } as T;
}

// ---- B6: durable alerts ------------------------------------------------------------------------
export interface WebhookAlert {
  tenantId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
}

/** Writes an AuditLog row (platform context when no tenant). Never throws: an alert must not mask the original outcome. */
export async function recordWebhookAlert(alert: WebhookAlert): Promise<void> {
  const data = {
    actorNameSnapshot: "system:stripe-webhook",
    tenantId: alert.tenantId,
    action: alert.action,
    targetType: alert.targetType,
    targetId: alert.targetId,
    metadata: alert.metadata as object,
  };
  try {
    if (alert.tenantId) await withTenantContext(alert.tenantId, (tx) => tx.auditLog.create({ data }));
    else await withPlatformContext((tx) => tx.auditLog.create({ data }));
  } catch (err) {
    logErr(`[stripe-webhook] could not write alert ${alert.action} for ${alert.targetId}:`, err);
  }
}

// ---- B1 / B2: preflight ------------------------------------------------------------------------
export interface OrderFacts {
  orderId: string;
  tenantId: string;
  status: string;
  stripeCheckoutSessionId: string | null;
  connectAccountId: string | null;
}

export interface GuardDeps {
  findOrderByPaymentIntent: (pi: string) => Promise<{ orderId: string; tenantId: string } | null>;
  loadOrder: (orderId: string) => Promise<OrderFacts | null>;
  chargePaymentIntent: (chargeId: string, stripeAccount?: string) => Promise<string | null>;
  alert: (a: WebhookAlert) => Promise<void>;
}

export const defaultGuardDeps: GuardDeps = {
  findOrderByPaymentIntent: async (pi) => {
    const rows = await prisma.$queryRaw<{ order_id: string; tenant_id: string }[]>`
      SELECT * FROM get_order_by_payment_intent(${pi})
    `;
    return rows[0] ? { orderId: rows[0].order_id, tenantId: rows[0].tenant_id } : null;
  },
  loadOrder: async (orderId) => {
    const ctx = await prisma.$queryRaw<{ tenant_id: string | null }[]>`
      SELECT * FROM get_order_tenant_context(${orderId})
    `;
    const tenantId = ctx[0]?.tenant_id;
    if (!tenantId) return null;
    return withTenantContext(tenantId, async (tx) => {
      const rows = await tx.$queryRaw<
        { status: string; stripeCheckoutSessionId: string | null; connectAccountId: string | null }[]
      >`
        SELECT o.status::text AS status, o."stripeCheckoutSessionId",
               (SELECT t."stripeConnectAccountId" FROM "Tenant" t WHERE t.id = o."tenantId") AS "connectAccountId"
        FROM "Order" o WHERE o.id = ${orderId} AND o."tenantId" = ${tenantId}
      `;
      const r = rows[0];
      return r ? { orderId, tenantId, ...r, connectAccountId: (await import("@/lib/stripe/connect-account-crypto")).decryptAccountId(r.connectAccountId) } : null;
    });
  },
  chargePaymentIntent: async (chargeId, stripeAccount) => {
    const { getStripe } = await import("@/lib/stripe/client");
    const c = await getStripe().charges.retrieve(chargeId, undefined, stripeAccount ? { stripeAccount } : undefined);
    return typeof c.payment_intent === "string" ? c.payment_intent : (c.payment_intent?.id ?? null);
  },
  alert: recordWebhookAlert,
};

export type Verdict = "proceed" | "skip";

const idOf = (v: unknown): string | null =>
  typeof v === "string" ? v : v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string" ? (v as { id: string }).id : null;

/** event.account must be absent (platform-account destination charge) or the order tenant's connected account. */
function accountMatches(event: Stripe.Event, facts: OrderFacts): boolean {
  if (!event.account) return true;
  return facts.connectAccountId === event.account;
}

async function rejectCrossTenant(event: Stripe.Event, facts: OrderFacts, deps: GuardDeps): Promise<Verdict> {
  payLog.error(`[stripe-webhook] ${event.id} (${event.type}): event.account does not match the order's tenant - rejected.`);
  await deps.alert({
    tenantId: facts.tenantId,
    action: WEBHOOK_ALERT_ACTIONS.CROSS_TENANT,
    targetType: "Order",
    targetId: facts.orderId,
    metadata: { stripeEventId: event.id, eventType: event.type, eventAccount: event.account ?? null },
  });
  return "skip";
}

const PARK_TYPES = new Set([
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.updated",
  "charge.dispute.closed",
  "refund.updated",
  "refund.failed",
  "charge.refund.updated",
]);
const SESSION_TYPES = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
]);

/**
 * Decide whether a money-affecting handler may run. Returns "skip" for a rejected (and alerted) event,
 * throws EventParkedError when the event must be retried later, "proceed" otherwise. Event types it
 * does not know about proceed untouched.
 */
export async function preflightEvent(event: Stripe.Event, deps: GuardDeps = defaultGuardDeps): Promise<Verdict> {
  if (SESSION_TYPES.has(event.type)) {
    const session = event.data.object as Stripe.Checkout.Session;
    const orderId = session.client_reference_id;
    if (!orderId || typeof orderId !== "string") {
      payLog.error(`[stripe-webhook] ${event.id}: Session ${session.id} has no client_reference_id.`);
      await deps.alert({
        tenantId: null,
        action: WEBHOOK_ALERT_ACTIONS.UNPROCESSABLE,
        targetType: "StripeEvent",
        targetId: event.id,
        metadata: { eventType: event.type, sessionId: session.id, reason: "no_client_reference_id", paymentIntent: idOf(session.payment_intent) },
      });
      return "skip";
    }
    const facts = await deps.loadOrder(orderId);
    if (!facts) {
      payLog.error(`[stripe-webhook] ${event.id}: no Order ${orderId} for Session ${session.id}.`);
      await deps.alert({
        tenantId: null,
        action: WEBHOOK_ALERT_ACTIONS.ORDER_NOT_FOUND,
        targetType: "StripeEvent",
        targetId: event.id,
        metadata: { eventType: event.type, sessionId: session.id, orderId, paymentIntent: idOf(session.payment_intent) },
      });
      return "skip";
    }
    if (!accountMatches(event, facts)) return rejectCrossTenant(event, facts, deps);
    // A reopened checkout can leave an older live Session that is still payable, so a Session id that
    // is not the order's current one is flagged for staff but never blocks a real payment.
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      if (facts.stripeCheckoutSessionId && facts.stripeCheckoutSessionId !== session.id) {
        await deps.alert({
          tenantId: facts.tenantId,
          action: WEBHOOK_ALERT_ACTIONS.SESSION_MISMATCH,
          targetType: "Order",
          targetId: orderId,
          metadata: { stripeEventId: event.id, sessionId: session.id, currentSessionId: facts.stripeCheckoutSessionId },
        });
      }
    }
    return "proceed";
  }

  if (!PARK_TYPES.has(event.type)) return "proceed";

  const obj = event.data.object as unknown as {
    id?: string;
    payment_intent?: unknown;
    charge?: unknown;
    metadata?: Record<string, string> | null;
  };
  const isCharge = event.type === "charge.refunded";
  let pi = idOf(obj.payment_intent);
  if (!pi && !isCharge) {
    const chargeId = idOf(obj.charge);
    if (chargeId) pi = await deps.chargePaymentIntent(chargeId, event.account ?? undefined);
  }
  if (!pi) {
    payLog.error(`[stripe-webhook] ${event.id} (${event.type}): cannot determine the PaymentIntent.`);
    await deps.alert({
      tenantId: null,
      action: WEBHOOK_ALERT_ACTIONS.UNPROCESSABLE,
      targetType: "StripeEvent",
      targetId: event.id,
      metadata: { eventType: event.type, objectId: obj.id ?? null, reason: "no_payment_intent" },
    });
    return "skip";
  }

  const located = await deps.findOrderByPaymentIntent(pi);
  let facts = located ? await deps.loadOrder(located.orderId) : null;
  if (!facts && isCharge) {
    // Charge-metadata fallback: ONLY trusted when the event comes from a connected account that
    // is the order tenant's own account.
    const metaOrderId = obj.metadata?.orderId;
    if (metaOrderId && event.account) {
      const candidate = await deps.loadOrder(metaOrderId);
      if (candidate && candidate.connectAccountId === event.account) facts = candidate;
    }
  }
  if (!facts) {
    // B1: refund/dispute before payment confirmation stored the PaymentIntent. Retry later.
    throw new EventParkedError(`${event.type} ${event.id}: no Order for PaymentIntent ${pi} yet - parked for retry.`);
  }
  if (!accountMatches(event, facts)) return rejectCrossTenant(event, facts, deps);
  if (facts.status === "pending") {
    throw new EventParkedError(`${event.type} ${event.id}: order ${facts.orderId} still pending - parked for retry.`);
  }
  return "proceed";
}
