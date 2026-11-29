import { decrementStock, restoreStock } from "@/lib/stock";
import { issueCreditNote } from "@/lib/orders/credit-note";
import { createHash } from "node:crypto";
import type Stripe from "stripe";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { markOrderRefundedFromWebhook, finalizeCustomerCancellation } from "@/lib/orders/state-machine";
import { logErr, payLog } from "@/lib/payments/log-err";
import { fromMinorUnits } from "@/lib/checkout/take-rate";
import { getStripe } from "@/lib/stripe/client";
import { sendRefundEmail, type RefundEmailParams } from "@/lib/notifications/refunds-disputes";
import { markInvoiceStale } from "@/lib/orders/invoice-stale";
import { enqueueEmailInTx, deliverQueuedEmailNow } from "@/lib/notifications/outbox";
import { eventAccountMatchesTenant } from "@/lib/payments/connect-guard";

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
  /** Tenant ownership check for event.account (defaults to the Tenant row). */
  accountMatchesTenant?: (tenantId: string, eventAccount: string | null | undefined) => Promise<boolean>;
}

/** Refunds embedded in a Charge payload are capped (~10); at or above that, page the API. */
const EMBEDDED_REFUNDS_CAP = 10;

async function defaultListRefunds(charge: Stripe.Charge, stripeAccount?: string): Promise<Stripe.Refund[]> {
  const embedded = (charge as unknown as { refunds?: { data?: Stripe.Refund[] } }).refunds?.data;
  if (embedded && embedded.length > 0 && embedded.length < EMBEDDED_REFUNDS_CAP) return embedded;
  return getStripe()
    .refunds.list({ charge: charge.id, limit: 100 }, stripeAccount ? { stripeAccount } : undefined)
    .autoPagingToArray({ limit: 1000 });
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
    if (rows[0]?.tenant_id) {
      // The metadata fallback is only trusted when the order has no PaymentIntent of its own or it
      // is this charge's (a different PaymentIntent is another payment, never this order's ledger).
      const ord = await withTenantContext(rows[0].tenant_id, (tx) =>
        tx.order.findFirst({ where: { id: metaOrderId, tenantId: rows[0].tenant_id! }, select: { stripePaymentIntentId: true } })
      );
      if (!ord) return null;
      if (ord.stripePaymentIntentId && ord.stripePaymentIntentId !== pi) return null;
      return { orderId: metaOrderId, tenantId: rows[0].tenant_id };
    }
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
    payLog.error(`${tag}: no Order for PaymentIntent ${String(charge.payment_intent)} - ignoring (acked).`);
    return;
  }
  const { orderId, tenantId } = located;
  const accountOk = deps.accountMatchesTenant ?? eventAccountMatchesTenant;
  if (!(await accountOk(tenantId, event.account))) {
    payLog.error(`${tag}: event account ${String(event.account)} does not belong to order ${orderId}'s tenant - ignoring (acked).`);
    return;
  }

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
    // F-1052: a numbered credit note for every confirmed refund increase (same transaction, order row already locked).
    if (after > before) await issueCreditNote(tx, { tenantId, orderId, before, after, currency: order.currency });

    let statusNote = "unchanged";
    const full = chargeFullyRefunded || after >= Number(order.total);
    if (full) {
      if (order.status === "refunded") {
        statusNote = "already_refunded";
      } else if (["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "delivered"].includes(order.status)) {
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

    let notify: null | { dedupeKey: string; payload: RefundEmailParams } = null;
    if (fresh.length > 0) {
      const o = await tx.order.findFirst({
        where: { id: orderId, tenantId },
        select: { currency: true, total: true, customer: { select: { email: true, name: true } }, tenant: { select: { name: true } } },
      });
      if (o) {
        const newest = fresh[fresh.length - 1];
        const payload: RefundEmailParams = {
          orderId,
          customerEmail: o.customer.email,
          customerName: o.customer.name,
          tenantName: o.tenant.name,
          currency: o.currency,
          refundAmount: fresh.reduce((sum, r) => sum + fromMinorUnits(r.amount, o.currency), 0),
          totalRefunded: after,
          orderTotal: Number(o.total),
          fullRefund: full,
          initiatedBy: sourceOf(newest),
        };
        const dedupeKey = `refund-email:${orderId}:${createHash("sha1").update(fresh.map((r) => r.id).sort().join(",")).digest("hex").slice(0, 24)}`;
        // Same transaction as the audit rows: committed together, so a crash/Resend error after
        // commit cannot lose the email (the outbox job retries it).
        await enqueueEmailInTx(tx, { tenantId, kind: "refund_email", dedupeKey, payload: payload as unknown as Prisma.InputJsonValue });
        notify = { dedupeKey, payload };
      }
    }
    return { before, after, full, statusNote, fresh, notify };
  });

  if (!outcome) {
    payLog.error(`${tag}: order ${orderId} vanished - ignoring.`);
    return;
  }
  payLog.info(
    `${tag}: order=${orderId} refundedAmount ${outcome.before} -> ${outcome.after} full=${outcome.full} status=${outcome.statusNote} newRefunds=${outcome.fresh.length}`
  );

  // A customer-cancelled order whose refund has now fully landed: finish the cancellation (restore stock
  // once, clear the refund-pending marker, notify). Idempotent and guarded by refundedAmount >= total, so
  // a replay or a refund issued from the Stripe dashboard is handled the same way as the normal flow.
  if (outcome.full && outcome.statusNote === "kept_cancelled") {
    try {
      await finalizeCustomerCancellation(orderId, tenantId);
    } catch (err) {
      logErr(`${tag}: finalize cancellation failed for order ${orderId} (the sweep retries):`, err);
    }
  }

  // Strictly after commit. Failure leaves the outbox row pending (retried every 5 minutes).
  if (outcome.notify) {
    await deliverQueuedEmailNow(tenantId, outcome.notify.dedupeKey, (payload) => deps.sendEmail(payload as RefundEmailParams));
  }
  // Module 12.2 (SRS 3.14.3): the refund changes what the invoice must show - flag the cached PDF
  // stale. Fire-and-forget and fully guarded: it can never affect refund processing.
  if (outcome.after > outcome.before) {
    try {
      void markInvoiceStale(tenantId, orderId).catch((err) => logErr(`${tag}: invoice stale flag failed for order ${orderId}:`, err));
    } catch (err) {
      logErr(`${tag}: invoice stale flag failed for order ${orderId}:`, err);
    }
  }
}

export async function handleChargeRefunded(event: Stripe.Event): Promise<void> {
  await processChargeRefunded(event, { listRefunds: defaultListRefunds, sendEmail: sendRefundEmail });
}

// ============================================================================================
// Refund FAILURE (refund.failed / refund.updated / charge.refund.updated). A refund can be created
// "pending" and later fail (closed card, bank rejection). Stripe then lowers charge.amount_refunded,
// so this handler re-reads the LIVE charge and is the one place refundedAmount may go DOWN. If the
// order had already been marked refunded it is put back to its pre-refund status, a customer/system
// cancellation is re-queued for the reconciliation sweep (refundPendingAt), and staff are alerted.
// ============================================================================================

export interface RefundFailedDeps {
  retrieveCharge: (chargeId: string, stripeAccount?: string) => Promise<Stripe.Charge>;
  alertStaff: (p: { orderId: string; tenantId: string; detail: string }) => Promise<unknown>;
  accountMatchesTenant?: (tenantId: string, eventAccount: string | null | undefined) => Promise<boolean>;
}

/** Undo a stock restore for an order that came back to life. All-or-nothing: if any line can no longer be taken (stock was resold), nothing changes and staff are told via the log. */
async function redecrementRestoredStock(tx: Prisma.TransactionClient, orderId: string, tenantId: string): Promise<void> {
  const claimed = await tx.order.updateMany({ where: { id: orderId, tenantId, stockRestoredAt: { not: null }, stockDecrementedAt: { not: null } }, data: { stockRestoredAt: null } });
  if (claimed.count === 0) return;
  const items = await tx.orderItem.findMany({ where: { orderId }, select: { productId: true, quantity: true }, orderBy: { productId: "asc" } });
  const taken: { productId: string; quantity: number }[] = [];
  for (const it of items) {
    const r = await decrementStock(tx, it.productId, it.quantity, { orderId });
    if (!r.success) {
      for (const t of taken) await restoreStock(tx, t.productId, t.quantity);
      await tx.order.updateMany({ where: { id: orderId, tenantId }, data: { stockRestoredAt: new Date() } });
      payLog.error(`[refund-failed-webhook] order ${orderId}: could not re-take stock for ${it.productId} (resold); stock left as restored - staff must reconcile.`);
      return;
    }
    taken.push(it);
  }
}

export async function processRefundFailed(event: Stripe.Event, deps: RefundFailedDeps): Promise<void> {
  const refund = event.data.object as Stripe.Refund;
  const tag = `[refund-failed-webhook] ${event.id} refund=${refund.id}`;
  if (refund.status !== "failed" && refund.status !== "canceled") return; // not a failure: nothing to undo
  const chargeId = typeof refund.charge === "string" ? refund.charge : (refund.charge?.id ?? null);
  if (!chargeId) {
    payLog.error(`${tag}: refund has no charge - ignoring (acked).`);
    return;
  }
  const charge = await deps.retrieveCharge(chargeId, event.account ?? undefined);
  const located = await resolveOrderForCharge(charge);
  if (!located) {
    payLog.error(`${tag}: no Order for charge ${chargeId} - ignoring (acked).`);
    return;
  }
  const { orderId, tenantId } = located;
  const accountOk = deps.accountMatchesTenant ?? eventAccountMatchesTenant;
  if (!(await accountOk(tenantId, event.account))) {
    payLog.error(`${tag}: event account does not belong to order ${orderId}'s tenant - ignoring (acked).`);
    return;
  }

  const result = await withTenantContext(tenantId, async (tx) => {
    const locked = await tx.$queryRaw<{ status: string; refundedAmount: Prisma.Decimal; currency: string; total: Prisma.Decimal; cancelledBy: string | null }[]>`
      SELECT status::text AS status, "refundedAmount", currency, total, "cancelledBy"::text AS "cancelledBy" FROM "Order"
      WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE
    `;
    const order = locked[0];
    if (!order) return null;
    // Live charge figure: already excludes the failed refund. This is the exact (non-monotonic) write.
    const newTotal = fromMinorUnits(charge.amount_refunded, order.currency);
    const before = Number(order.refundedAmount);
    if (newTotal >= before) return { alreadyCounted: true as const, before, after: before };
    await tx.$executeRaw`UPDATE "Order" SET "refundedAmount" = ${newTotal}::numeric WHERE id = ${orderId} AND "tenantId" = ${tenantId}`;

    let statusNote = order.status;
    if (order.status === "refunded" && newTotal < Number(order.total)) {
      const prev = await tx.auditLog.findFirst({
        where: { tenantId, targetType: "Order", targetId: orderId, action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED, metadata: { path: ["to"], equals: "refunded" } },
        orderBy: { createdAt: "desc" },
        select: { metadata: true },
      });
      const from = (prev?.metadata as { from?: string } | null)?.from;
      const back = from && ["payment_confirmed", "processing", "shipped", "delivered", "disputed", "cancelled"].includes(from) ? from : "payment_confirmed";
      const upd = await tx.$executeRaw`UPDATE "Order" SET status = ${back}::"OrderStatus" WHERE id = ${orderId} AND "tenantId" = ${tenantId} AND status = 'refunded'`;
      if (upd === 1) {
        statusNote = back;
        // 16.1 sweep: the earlier full refund restored stock (stockRestoredAt). The order is live again, so take
        // that stock back out and re-arm the once-only claim; otherwise stock drifts up. A cancelled order stays restored.
        if (back !== "cancelled") await redecrementRestoredStock(tx, orderId, tenantId);
        await tx.auditLog.create({
          data: { actorNameSnapshot: "system", tenantId, action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED, targetType: "Order", targetId: orderId, metadata: { from: "refunded", to: back, requested: back, reason: "refund_failed", refundId: refund.id } },
        });
      }
    }
    // A cancelled order whose money never returned goes back to the sweep until it really is refunded.
    if (order.status === "cancelled" || statusNote === "cancelled") {
      await tx.order.updateMany({ where: { id: orderId, tenantId, refundPendingAt: null }, data: { refundPendingAt: new Date() } });
    }
    const dupe = await tx.auditLog.findFirst({
      where: { tenantId, targetType: "Order", targetId: orderId, action: AUDIT_ACTIONS.ORDER_REFUND_FAILED, metadata: { path: ["refundId"], equals: refund.id } },
      select: { id: true },
    });
    if (!dupe) {
      await tx.auditLog.create({
        data: {
          actorNameSnapshot: "stripe",
          tenantId,
          action: AUDIT_ACTIONS.ORDER_REFUND_FAILED,
          targetType: "Order",
          targetId: orderId,
          metadata: { refundId: refund.id, amount: fromMinorUnits(refund.amount, order.currency), failureReason: refund.failure_reason ?? null, status: refund.status, refundedAmountBefore: before, refundedAmountAfter: newTotal, stripeEventId: event.id },
        },
      });
    }
    return { alreadyCounted: false as const, before, after: newTotal, statusNote, firstTime: !dupe };
  });
  if (!result) return;
  payLog.info(`${tag}: order=${orderId} refundedAmount ${result.before} -> ${result.after}`);
  if (result.alreadyCounted) return;
  try {
    void markInvoiceStale(tenantId, orderId).catch(() => undefined);
  } catch {
    /* best effort */
  }
  if (result.firstTime) {
    await deps
      .alertStaff({ orderId, tenantId, detail: `A refund of ${fromMinorUnits(refund.amount, charge.currency.toUpperCase())} failed after it was issued (${refund.failure_reason ?? refund.status}). The order total was corrected; please retry the refund.` })
      .catch((err) => logErr(`${tag}: staff alert failed:`, err));
  }
}

export async function handleRefundFailed(event: Stripe.Event): Promise<void> {
  const notif = await import("@/lib/orders/notifications");
  await processRefundFailed(event, {
    retrieveCharge: (id, acct) => getStripe().charges.retrieve(id, undefined, acct ? { stripeAccount: acct } : undefined),
    alertStaff: (p) => notif.enqueueStaffOrderAlert({ ...p, kind: "refund_failed" }),
  });
}
