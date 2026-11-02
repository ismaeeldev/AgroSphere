import type Stripe from "stripe";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { markOrderRefundedFromWebhook } from "@/lib/orders/state-machine";
import { fromMinorUnits } from "@/lib/checkout/take-rate";
import { getStripe } from "@/lib/stripe/client";
import { sendRefundEmail } from "@/lib/notifications/refunds-disputes";
import { markInvoiceStale } from "@/lib/orders/invoice-stale";

// ============================================================================================
// Module 8.5 — `charge.refunded` handler (registered in lib/stripe/webhook-router.ts).
//
// Driven by the CHARGE, not by our refund route, so a refund issued straight from the tenant's own
// Stripe Express dashboard is handled identically (order found via the PaymentIntent -> Order
// lookup, with Charge.metadata.orderId as a fallback).
//
// Idempotent beyond 8.3's event-id dedup:
//   - Order.refundedAmount = GREATEST(current, charge.amount_refunded). It is cumulative and
//     monotonic, so a redelivery, a reordered pair of events or a concurrent twin can never
//     double-count. This handler is the ONLY writer of the field.
//   - One AuditLog row per Stripe refund id (existing ids are skipped), and the customer email
//     is sent only for refunds that were new in this run.
//   - The Order row is locked FOR UPDATE, so concurrent runs serialise.
// Full vs partial: full when the charge is fully refunded -> Order.status becomes `refunded` via
// 6.5's gate; partial leaves Order.status untouched (annotated by refundedAmount only).
// ============================================================================================

export interface RefundHandlerDeps {
  /** Refunds of a charge. Default: charge.refunds.data when the payload carries it, else Stripe. */
  listRefunds: (charge: Stripe.Charge, stripeAccount?: string) => Promise<Stripe.Refund[]>;
  sendEmail: typeof sendRefundEmail;
}

async function defaultListRefunds(charge: Stripe.Charge, stripeAccount?: string): Promise<Stripe.Refund[]> {
  const embedded = (charge as unknown as { refunds?: { data?: Stripe.Refund[] } }).refunds?.data;
  if (embedded && embedded.length > 0) return embedded;
  const list = await getStripe().refunds.list({ charge: charge.id, limit: 100 }, stripeAccount ? { stripeAccount } : undefined);
  return list.data;
}

export async function resolveOrderForCharge(
  charge: Stripe.Charge
): Promise<{ orderId: string; tenantId: string } | null> {
  const pi = typeof charge.payment_intent === "string" ? charge.payment_intent : (charge.payment_intent?.id ?? null);
  if (pi) {
    const rows = await prisma.$queryRaw<{ order_id: string; tenant_id: string }[]>`
      SELECT * FROM get_order_by_payment_intent(${pi})
    `;
    if (rows[0]) return { orderId: rows[0].order_id, tenantId: rows[0].tenant_id };
  }
  const metaOrderId = charge.metadata?.orderId;
  if (metaOrderId) {
    const rows = await prisma.$queryRaw<{ tenant_id: string | null }[]>`
      SELECT * FROM get_order_tenant_context(${metaOrderId})
    `;
    if (rows[0]?.tenant_id) return { orderId: metaOrderId, tenantId: rows[0].tenant_id };
  }
  return null;
}

type RefundSource = "staff" | "customer" | "system" | "external";

function sourceOf(refund: Stripe.Refund): RefundSource {
  const by = refund.metadata?.initiatedBy;
  return by === "staff" || by === "customer" || by === "system" ? by : "external";
}

export async function processChargeRefunded(event: Stripe.Event, deps: RefundHandlerDeps): Promise<void> {
  const charge = event.data.object as Stripe.Charge;
  const tag = `[refund-webhook] ${event.id} charge=${charge.id}`;

  const located = await resolveOrderForCharge(charge);
  if (!located) {
    console.error(`${tag}: no Order for PaymentIntent ${String(charge.payment_intent)} - ignoring (acked).`);
    return;
  }
  const { orderId, tenantId } = located;

  const refunds = (await deps.listRefunds(charge, event.account ?? undefined)).filter(
    (r) => r.status === "succeeded" || r.status === "pending"
  );
  const confirmedMinor = Math.max(
    charge.amount_refunded,
    refunds.filter((r) => r.status === "succeeded").reduce((s, r) => s + r.amount, 0)
  );
  const chargeFullyRefunded = charge.refunded === true || confirmedMinor >= charge.amount;

  const outcome = await withTenantContext(tenantId, async (tx) => {
    const locked = await tx.$queryRaw<{ status: string; refundedAmount: Prisma.Decimal; currency: string; total: Prisma.Decimal }[]>`
      SELECT status::text AS status, "refundedAmount", currency, total FROM "Order"
      WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE
    `;
    const order = locked[0];
    if (!order) return null;

    const newTotal = fromMinorUnits(confirmedMinor, order.currency);
    const before = Number(order.refundedAmount);
    // Monotonic cumulative total (never decremented, never double-counted).
    await tx.$executeRaw`
      UPDATE "Order" SET "refundedAmount" = GREATEST("refundedAmount", ${newTotal}::numeric)
      WHERE id = ${orderId} AND "tenantId" = ${tenantId}
    `;
    const after = Math.max(before, newTotal);

    let statusNote = "unchanged";
    const full = chargeFullyRefunded || after >= Number(order.total);
    if (full) {
      if (order.status === "refunded") {
        statusNote = "already_refunded";
      } else if (["payment_confirmed", "processing", "shipped", "delivered"].includes(order.status)) {
        const r = await markOrderRefundedFromWebhook(tx, orderId, tenantId);
        statusNote = r.success ? "refunded" : `transition_failed:${r.error}`;
      } else {
        // cancelled (customer cancellation: 6.5 already settled the status), disputed, oversold, ...
        statusNote = `kept_${order.status}`;
      }
    }

    // Audit: one row per Stripe refund id not yet recorded.
    const existing = await tx.auditLog.findMany({
      where: { tenantId, targetType: "Order", targetId: orderId, action: AUDIT_ACTIONS.ORDER_REFUNDED },
      select: { metadata: true },
    });
    const seen = new Set(existing.map((a) => (a.metadata as { refundId?: string } | null)?.refundId).filter(Boolean));
    const fresh = refunds.filter((r) => !seen.has(r.id));
    for (const r of fresh) {
      const src = sourceOf(r);
      await tx.auditLog.create({
        data: {
          actorUserId: r.metadata?.actorUserId ?? null,
          actorNameSnapshot: src === "staff" ? (r.metadata?.actorName ?? "staff") : src === "customer" ? "customer" : src === "system" ? "system" : "stripe_dashboard",
          tenantId,
          action: AUDIT_ACTIONS.ORDER_REFUNDED,
          targetType: "Order",
          targetId: orderId,
          metadata: {
            refundId: r.id,
            amount: fromMinorUnits(r.amount, order.currency),
            currency: order.currency,
            initiatedBy: src,
            full,
            cumulativeRefunded: after,
            stripeEventId: event.id,
          },
        },
      });
    }

    let notify: null | {
      customerEmail: string;
      customerName: string;
      tenantName: string;
      currency: string;
      orderTotal: number;
    } = null;
    if (fresh.length > 0) {
      const o = await tx.order.findFirst({
        where: { id: orderId, tenantId },
        select: { currency: true, total: true, customer: { select: { email: true, name: true } }, tenant: { select: { name: true } } },
      });
      if (o) {
        notify = {
          customerEmail: o.customer.email,
          customerName: o.customer.name,
          tenantName: o.tenant.name,
          currency: o.currency,
          orderTotal: Number(o.total),
        };
      }
    }
    return { before, after, full, statusNote, fresh, notify };
  });

  if (!outcome) {
    console.error(`${tag}: order ${orderId} vanished - ignoring.`);
    return;
  }
  console.log(
    `${tag}: order=${orderId} refundedAmount ${outcome.before} -> ${outcome.after} full=${outcome.full} status=${outcome.statusNote} newRefunds=${outcome.fresh.length}`
  );

  // Strictly after commit; failures never undo or retry the refund bookkeeping.
  if (outcome.notify && outcome.fresh.length > 0) {
    const n = outcome.notify;
    const newest = outcome.fresh[outcome.fresh.length - 1];
    const thisRefund = outcome.fresh.reduce((s, r) => s + fromMinorUnits(r.amount, n.currency), 0);
    try {
      await deps.sendEmail({
        orderId,
        customerEmail: n.customerEmail,
        customerName: n.customerName,
        tenantName: n.tenantName,
        currency: n.currency,
        refundAmount: thisRefund,
        totalRefunded: outcome.after,
        orderTotal: n.orderTotal,
        fullRefund: outcome.full,
        initiatedBy: sourceOf(newest),
      });
    } catch (err) {
      // TODO Module 14.2: Sentry.captureException
      console.error(`${tag}: refund email failed for order ${orderId}:`, err);
    }
  }
  // Module 12.2 (SRS 3.14.3): the refund changes what the invoice must show - flag the cached PDF
  // stale. Fire-and-forget and fully guarded: it can never affect refund processing.
  if (outcome.after > outcome.before) {
    try {
      void markInvoiceStale(tenantId, orderId).catch((err) => console.error(`${tag}: invoice stale flag failed for order ${orderId}:`, err));
    } catch (err) {
      console.error(`${tag}: invoice stale flag failed for order ${orderId}:`, err);
    }
  }
}

export async function handleChargeRefunded(event: Stripe.Event): Promise<void> {
  await processChargeRefunded(event, { listRefunds: defaultListRefunds, sendEmail: sendRefundEmail });
}
