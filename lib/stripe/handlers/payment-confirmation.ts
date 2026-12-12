import { clearPurchasedFromCart } from "@/lib/cart/purge-purchased";
import { customerOrderUrl } from "@/lib/notifications/order-confirmation";
import { enqueueStaffOrderAlert } from "@/lib/orders/notifications";
import type Stripe from "stripe";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { transitionOrderStatus } from "@/lib/orders/state-machine";
import { fromMinorUnits, toMinorUnits } from "@/lib/checkout/take-rate";
import { recordWebhookAlert, WEBHOOK_ALERT_ACTIONS } from "../webhook-guards";
import { redeemDiscountCode } from "@/lib/discounts/redemption";
import {
  sendOrderConfirmationEmail,
  sendOversoldStaffAlertEmail,
  sendLatePaymentAlertEmail,
} from "@/lib/notifications/order-confirmation";
import { issueRefund } from "@/lib/payments/issue-refund";
import { lateRefundKeyVersion } from "@/lib/payments/refund-retry-version";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { logErr, payLog } from "@/lib/payments/log-err";
import { reconcileOrderStripeFeeSafe } from "@/lib/payments/fee-reconcile";
import { inngest } from "@/lib/inngest/client";
import { writeOutbox } from "@/lib/notifications/outbox";

// Module 8.4 — `checkout.session.completed` handler (registered in lib/stripe/webhook-router.ts).
// Calls 6.5's transitionOrderStatus (which owns the atomic decrement / oversold branching) and 6.6's
// redeemDiscountCode on ONE withTenantContext transaction. No stock/status logic lives here.
// No tenant-status (suspension) check, by spec: the farmer already paid.

class NonRetryable extends Error {}

/**
 * B3: does a settled Session match the stored (pre-tax) order? Stripe Tax is added on top, so
 * amount_total - amount_tax must equal Order.total (1 minor unit of rounding slack) and the currency
 * must be the order's. Pure: exported for tests.
 */
export function checkSessionAmounts(
  order: { currency: string; total: number },
  session: { currency: string | null | undefined; amountTotal: number; amountTax: number }
): { ok: true } | { ok: false; reason: string } {
  if ((session.currency ?? "").toUpperCase() !== order.currency.toUpperCase()) {
    return { ok: false, reason: `currency ${session.currency ?? "?"} vs order ${order.currency}` };
  }
  const expectedPreTax = toMinorUnits(order.total, order.currency);
  const preTax = session.amountTotal - session.amountTax;
  if (session.amountTax < 0 || Math.abs(preTax - expectedPreTax) > 1) {
    return { ok: false, reason: `pre-tax ${preTax} vs order ${expectedPreTax} (minor units)` };
  }
  return { ok: true };
}

async function alertSilentFailure(args: {
  tenantId: string | null;
  orderId: string | null;
  eventId: string;
  sessionId: string;
  paymentIntentId: string | null;
  reason: string;
}): Promise<void> {
  await recordWebhookAlert({
    tenantId: args.tenantId,
    action: WEBHOOK_ALERT_ACTIONS.UNPROCESSABLE,
    targetType: args.orderId ? "Order" : "StripeEvent",
    targetId: args.orderId ?? args.eventId,
    metadata: { stripeEventId: args.eventId, sessionId: args.sessionId, paymentIntentId: args.paymentIntentId, reason: args.reason },
  });
}

type Outcome =
  | { kind: "skipped"; reason: string }
  | { kind: "done"; status: string; changed: boolean }
  // A settled payment for an order that is already cancelled / payment_failed / refunded (audit H2).
  | { kind: "late_payment"; status: string; hasPaymentIntent: boolean; samePayment: boolean };

const LATE_PAYMENT_STATUSES = ["cancelled", "payment_failed", "refunded"];

async function resolveOrderTenant(orderId: string): Promise<string | null> {
  const rows = await prisma.$queryRaw<{ tenant_id: string | null }[]>`
    SELECT * FROM get_order_tenant_context(${orderId})
  `;
  return rows[0]?.tenant_id ?? null;
}

export async function handlePaymentConfirmation(event: Stripe.Event): Promise<void> {
  const session = event.data.object as Stripe.Checkout.Session;
  const orderId = session.client_reference_id;
  if (!orderId || typeof orderId !== "string") {
    payLog.error(`[payment-confirmation] ${event.id}: Session ${session.id} has no client_reference_id — nothing to confirm.`);
    await alertSilentFailure({ tenantId: null, orderId: null, eventId: event.id, sessionId: session.id, paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null), reason: "no_client_reference_id" });
    return;
  }
  // Async payment methods: only a settled Session confirms an order.
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
    payLog.warn(
      `[payment-confirmation] ${event.id}: Session ${session.id} payment_status=${session.payment_status} — not confirming order ${orderId}.`
    );
    return;
  }
  const tenantId = await resolveOrderTenant(orderId);
  if (!tenantId) {
    payLog.error(`[payment-confirmation] ${event.id}: no Order ${orderId} for Session ${session.id} — ignoring.`);
    await alertSilentFailure({ tenantId: null, orderId: null, eventId: event.id, sessionId: session.id, paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null), reason: "order_not_found:" + orderId });
    return;
  }
  const paymentIntentId =
    typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);

  let outcome: Outcome;
  try {
    // ONE transaction: row lock -> discount redemption -> transition (decrement or oversold).
    outcome = await withTenantContext(tenantId, async (tx): Promise<Outcome> => {
      // Lock first so a concurrent/redelivered run serialises here and sees the committed status;
      // redemption is only attempted while the order is still pending (never twice).
      const locked = await tx.$queryRaw<
        {
          status: string;
          discountId: string | null;
          customerId: string;
          stripePaymentIntentId: string | null;
          currency: string;
          total: Prisma.Decimal;
        }[]
      >`
        SELECT status::text AS status, "discountId", "customerId", "stripePaymentIntentId", currency, total FROM "Order"
        WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE
      `;
      const order = locked[0];
      if (!order) return { kind: "skipped", reason: "order_not_found" };

      if (order.status !== "pending") {
        // Already processed (redelivery / second line of defence): no redemption, no decrement, no
        // notification. Confirmed/oversold go through 6.5's same-status no-op; later statuses
        // (processing, shipped, ...) mean it was long since confirmed.
        if (
          paymentIntentId !== null &&
          order.stripePaymentIntentId !== null &&
          order.stripePaymentIntentId !== paymentIntentId &&
          order.status !== "pending"
        ) {
          // A DIFFERENT PaymentIntent settled for an order that already carries its own payment
          // (second Checkout Session paid): the customer was double-charged -> refund this one.
          return { kind: "late_payment", status: order.status, hasPaymentIntent: true, samePayment: false };
        }
        if (order.status === "payment_confirmed" || order.status === "payment_confirmed_oversold") {
          const r = await transitionOrderStatus(orderId, "payment_confirmed", { initiator: "system", tenantId }, tx);
          if (!r.success) throw new NonRetryable(`order ${orderId} no-op confirm failed: ${r.error}`);
        } else if (LATE_PAYMENT_STATUSES.includes(order.status)) {
          return {
            kind: "late_payment",
            status: order.status,
            hasPaymentIntent: order.stripePaymentIntentId !== null,
            // Same PaymentIntent the order already carries = a payment confirmed earlier that has
            // since been cancelled/refunded through the normal flows: nothing new to undo.
            samePayment: paymentIntentId !== null && order.stripePaymentIntentId === paymentIntentId,
          };
        }
        return { kind: "done", status: order.status, changed: false };
      }

      // Audit M8-3 B3 / qa8f: a settled Session that does not match the stored order (wrong currency, or
      // amount_total - tax != order total) must NOT confirm it: stock, discount and fulfilment stay
      // untouched, staff get ONE note + alert per Session and reconcile in Stripe. The sweep re-runs this
      // hourly; the audit row below is the dedupe marker.
      if (typeof session.amount_total === "number") {
        const check = checkSessionAmounts(
          { currency: order.currency, total: Number(order.total) },
          { currency: session.currency, amountTotal: session.amount_total, amountTax: session.total_details?.amount_tax ?? 0 }
        );
        if (!check.ok) {
          payLog.error(`[payment-confirmation] ${event.id}: Session ${session.id} amounts do not match order ${orderId} (${check.reason}) - NOT confirming.`);
          const seen = await tx.auditLog.findFirst({
            where: { tenantId, targetType: "Order", targetId: orderId, action: WEBHOOK_ALERT_ACTIONS.AMOUNT_MISMATCH, metadata: { path: ["sessionId"], equals: session.id } },
            select: { id: true },
          });
          if (!seen) {
            await tx.orderNote.create({
              data: {
                orderId,
                authorUserId: "system",
                authorNameSnapshot: "System",
                body: `Stripe settled a payment that does not match this order (${check.reason}). The order was NOT confirmed - please reconcile in Stripe (refund or fix the order).`,
              },
            });
            await tx.auditLog.create({
              data: {
                actorNameSnapshot: "system",
                tenantId,
                action: WEBHOOK_ALERT_ACTIONS.AMOUNT_MISMATCH,
                targetType: "Order",
                targetId: orderId,
                metadata: {
                  stripeEventId: event.id,
                  sessionId: session.id,
                  paymentIntentId,
                  reason: check.reason,
                  sessionCurrency: session.currency ?? null,
                  amountTotalMinor: session.amount_total,
                  amountTaxMinor: session.total_details?.amount_tax ?? null,
                  orderCurrency: order.currency,
                  orderTotal: Number(order.total),
                },
              },
            });
          }
          return { kind: "done", status: "pending", changed: false };
        }
      }

      if (order.discountId) {
        const redemption = await redeemDiscountCode(order.discountId, order.customerId, orderId, tx);
        if (!redemption.success) {
          // DECISION: the farmer already paid the discounted amount via Stripe; never fail/roll back
          // or recharge. Complete at the charged price and log (platform-absorbed edge case).
          payLog.error(
            `[payment-confirmation] Discount ${order.discountId} exhausted (${redemption.reason}) before redemption for order ${orderId} — proceeding without redemption.`
          );
          // Visible marker for the farmer (staff-only order note) + audit row, same transaction.
          await tx.orderNote.create({
            data: {
              orderId,
              authorUserId: "system",
              authorNameSnapshot: "System",
              body: `Discount code was NOT redeemed (${redemption.reason}): its usage limit was reached before payment completed, but the customer was charged the discounted price.`,
            },
          });
          await tx.auditLog.create({
            data: {
              actorNameSnapshot: "system",
              tenantId,
              action: AUDIT_ACTIONS.DISCOUNT_REDEMPTION_FAILED,
              targetType: "Order",
              targetId: orderId,
              metadata: { discountId: order.discountId, reason: redemption.reason, stripeEventId: event.id },
            },
          });
        }
      }

      const result = await transitionOrderStatus(orderId, "payment_confirmed", { initiator: "system", tenantId }, tx);
      if (!result.success) throw new NonRetryable(`transition failed for order ${orderId}: ${result.error}`);

      if (paymentIntentId) {
        await tx.order.updateMany({ where: { id: orderId, tenantId }, data: { stripePaymentIntentId: paymentIntentId } });
      }
      // 8.2 creates the Order with tax 0 and a pre-tax total (Stripe Tax is added on the Session):
      // record what was actually charged so Order.total/tax reconcile with Session.amount_total.
      // Audit M8-3 B3: never overwrite blindly. The Session must be in the order's currency and
      // amount_total - tax must equal the stored pre-tax total; otherwise keep the stored figures
      // and leave a staff-visible note + audit row (the customer's payment is still confirmed).
      if (typeof session.amount_total === "number") {
        // (the mismatch case never reaches here: it is parked before the transition above)
        const cur = order.currency.toUpperCase();
        const taxMinor = session.total_details?.amount_tax ?? 0;
        await tx.order.updateMany({
          where: { id: orderId, tenantId },
          data: {
            tax: fromMinorUnits(taxMinor, cur).toFixed(2),
            total: fromMinorUnits(session.amount_total, cur).toFixed(2),
          },
        });
      }
      // Payment is taken: clear the purchased lines from the customer's cart (7.6 handoff).
      // F-2405: only what was ordered leaves the cart (loose lines and bundle lines), never a quantity added afterwards.
      await clearPurchasedFromCart(tx, tenantId, order.customerId, orderId);
      return { kind: "done", status: result.status ?? "payment_confirmed", changed: result.changed === true };
    });
  } catch (err) {
    if (err instanceof NonRetryable) {
      // Retrying cannot help (e.g. order cancelled before payment landed) — surface loudly, ack.
      payLog.error(
        `[payment-confirmation] ${event.id}: ${err.message} (payment captured — needs manual review, e.g. refund).`
      );
      await alertSilentFailure({ tenantId, orderId, eventId: event.id, sessionId: session.id, paymentIntentId, reason: "non_retryable:" + err.message.slice(0, 200) });
      return;
    }
    throw err; // transient: Inngest retries; the whole tx rolled back (incl. discount redemption)
  }

  if (outcome.kind === "late_payment") {
    await handleLatePayment({ event, session, orderId, tenantId, paymentIntentId, outcome });
    return;
  }
  if (outcome.kind === "skipped") {
    payLog.error(`[payment-confirmation] ${event.id}: order ${orderId} ${outcome.reason}.`);
    await alertSilentFailure({ tenantId, orderId, eventId: event.id, sessionId: session.id, paymentIntentId, reason: "skipped:" + outcome.reason });
    return;
  }
  // Stripe fee pass-through: swap the estimated application fee for the ACTUAL Stripe fee (idempotent, so it
  // also runs on a redelivery). Never fails the confirmation: a failure is queued for the Inngest retry job.
  if (outcome.kind === "done" && paymentIntentId && outcome.status !== "pending") {
    const rec = await reconcileOrderStripeFeeSafe(tenantId, orderId);
    if (rec.status === "failed") {
      payLog.warn(`[payment-confirmation] ${event.id}: fee reconcile for order ${orderId} pending (${rec.reason}) - queued for retry.`);
      await inngest.send({ id: `fee-reconcile:${orderId}`, name: "order/fee-reconcile.v1", data: { orderId, tenantId } }).catch((e) => logErr(`[payment-confirmation] fee-reconcile enqueue failed for order ${orderId}:`, e));
    }
  }
  // Redelivery / no-op: no second email.
  if (!outcome.changed) return;

  // Notifications: strictly after commit, independent try/catch — never undo or retry the transition.
  const oversold = outcome.status === "payment_confirmed_oversold";
  try {
    const ctx = await withTenantContext(tenantId, async (tx) => {
      const o = await tx.order.findFirst({
        where: { id: orderId, tenantId },
        select: {
          subtotal: true,
          total: true,
          currency: true,
          discountAmount: true,
          tax: true,
          shippingAddress: true,
          customer: { select: { email: true, name: true, emailVerified: true } },
          tenant: { select: { name: true, subdomain: true } },
          items: { select: { name: true, price: true, quantity: true } },
        },
      });
      const staff = oversold
        ? await tx.user.findMany({
            where: { tenantId, roles: { hasSome: ["tenant_owner", "tenant_admin", "order_manager"] } },
            select: { email: true },
          })
        : [];
      return { o, staff };
    });
    if (!ctx.o) return;
    const o = ctx.o;
    const confirmationPayload = {
        orderId,
        customerEmail: o.customer.email,
        customerName: o.customer.name,
        emailVerified: o.customer.emailVerified !== null, // F-213
        tenantName: o.tenant.name,
        oversold,
        currency: o.currency,
        items: o.items.map((i) => ({ name: i.name, price: Number(i.price), quantity: i.quantity })),
        subtotal: Number(o.subtotal),
        discountAmount: Number(o.discountAmount),
        tax: Number(o.tax),
        total: Number(o.total),
        shippingAddress: (o.shippingAddress ?? {}) as Record<string, unknown>,
        invoicePdfUrl: undefined,
        orderUrl: customerOrderUrl(o.tenant.subdomain, orderId), // SD-305
    };
    try {
      await sendOrderConfirmationEmail(confirmationPayload);
    } catch (err) {
      // Email failure is non-fatal: logged (redacted) and the order stays confirmed. A-016: parked in the durable outbox (5-minute retry job, backoff, audit row on give-up).
      logErr(`[payment-confirmation] confirmation email failed for order ${orderId}:`, err);
      await writeOutbox({ tenantId, kind: "order_confirmation_email", dedupeKey: `order-confirmation:${orderId}`, payload: JSON.parse(JSON.stringify(confirmationPayload)) as Prisma.InputJsonValue, lastError: err instanceof Error ? err.message : String(err) });
    }
    // F-1354: tell the staff a paid order arrived (oversold orders have their own, more urgent alert below). Once per order.
    if (!oversold) await enqueueStaffOrderAlert({ orderId, tenantId, kind: "new_order" }).catch(() => false);
    if (oversold) {
      const alertPayload = { staffEmails: ctx.staff.map((s) => s.email), tenantName: o.tenant.name, orderId };
      try {
        await sendOversoldStaffAlertEmail(alertPayload);
      } catch (err) {
        logErr(`[payment-confirmation] oversold staff alert failed for order ${orderId}:`, err);
        await writeOutbox({ tenantId, kind: "oversold_alert_email", dedupeKey: `oversold-alert:${orderId}`, payload: alertPayload, lastError: err instanceof Error ? err.message : String(err) });
      }
    }
  } catch (err) {
    logErr(`[payment-confirmation] notification context load failed for order ${orderId}:`, err);
  }
}

// ---- Module 8 audit H2 --------------------------------------------------------------------------
// The farmer paid for an order that is no longer payable. Money is captured, so: refund it in full
// through the shared issueRefund (initiatedBy "system"), record an AuditLog row, alert staff.
// Idempotent under redelivery: one AuditLog row per Checkout Session id gates everything; the Stripe
// refund itself is protected by issueRefund's idempotency key and by Stripe rejecting a refund of an
// already fully refunded charge (treated as "already done"). No stock is touched: none was taken.
async function handleLatePayment(args: {
  event: Stripe.Event;
  session: Stripe.Checkout.Session;
  orderId: string;
  tenantId: string;
  paymentIntentId: string | null;
  outcome: Extract<Outcome, { kind: "late_payment" }>;
}): Promise<void> {
  const { event, session, orderId, tenantId, paymentIntentId, outcome } = args;
  const tag = `[payment-confirmation] ${event.id}`;
  if (outcome.samePayment) {
    payLog.info(`${tag}: order ${orderId} is "${outcome.status}" but this payment was already confirmed earlier - nothing to do.`);
    return;
  }
  if (!paymentIntentId) {
    payLog.error(`${tag}: Session ${session.id} settled with no PaymentIntent for ${outcome.status} order ${orderId} - nothing to refund.`);
    return;
  }

  const findAudit = (action: string) =>
    withTenantContext(tenantId, (tx) =>
      tx.auditLog.findFirst({
        where: { tenantId, targetType: "Order", targetId: orderId, action, metadata: { path: ["sessionId"], equals: session.id } },
        select: { id: true },
      })
    );
  if (await findAudit(AUDIT_ACTIONS.ORDER_LATE_PAYMENT_REFUNDED)) {
    payLog.info(`${tag}: late payment for Session ${session.id} already refunded - skipping (redelivery).`);
    return;
  }

  const currency = (session.currency ?? "usd").toUpperCase();
  const refund = await issueRefund({
    tenantId,
    orderId,
    amount: "full",
    initiatedBy: "system",
    paymentCaptured: { paymentIntentId },
    keyVersion: lateRefundKeyVersion(event.created), // PAY-5: a cached Stripe failure is not replayed for 24h
  });
  const alreadyRefunded = !refund.success && refund.error === "already_fully_refunded";
  const staff = await withTenantContext(tenantId, async (tx) => ({
    emails: (
      await tx.user.findMany({
        where: { tenantId, roles: { hasSome: ["tenant_owner", "tenant_admin", "order_manager", "finance_manager"] } },
        select: { email: true },
      })
    ).map((u) => u.email),
    tenantName: (await tx.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }))?.name ?? "Your store",
  }));
  const amount = typeof session.amount_total === "number" ? fromMinorUnits(session.amount_total, currency) : undefined;

  if (!refund.success && !alreadyRefunded) {
    payLog.error(`${tag}: AUTO-REFUND FAILED for order ${orderId} (${outcome.status}): ${refund.error} - ${refund.message}`);
    if (!(await findAudit(AUDIT_ACTIONS.ORDER_LATE_PAYMENT_REFUND_FAILED))) {
      await withTenantContext(tenantId, (tx) =>
        tx.auditLog.create({
          data: {
            actorNameSnapshot: "system",
            tenantId,
            action: AUDIT_ACTIONS.ORDER_LATE_PAYMENT_REFUND_FAILED,
            targetType: "Order",
            targetId: orderId,
            metadata: { sessionId: session.id, paymentIntentId, previousStatus: outcome.status, error: refund.error ?? "unknown", stripeEventId: event.id },
          },
        })
      );
      await sendLatePaymentAlertEmail({
        staffEmails: staff.emails,
        tenantName: staff.tenantName,
        orderId,
        orderStatus: outcome.status,
        outcome: "refund_failed",
        amount,
        currency,
      }).catch((e) => logErr(`${tag}: refund-failed alert email failed:`, e));
    }
    // Retried by Inngest: a transient Stripe failure heals; the audit row above keeps the alert single.
    throw new Error(`late-payment auto-refund failed for order ${orderId}: ${refund.error}`);
  }

  await withTenantContext(tenantId, (tx) =>
    tx.auditLog.create({
      data: {
        actorNameSnapshot: "system",
        tenantId,
        action: AUDIT_ACTIONS.ORDER_LATE_PAYMENT_REFUNDED,
        targetType: "Order",
        targetId: orderId,
        metadata: {
          sessionId: session.id,
          paymentIntentId,
          previousStatus: outcome.status,
          refundId: refund.refundId ?? null,
          amount: refund.amount ?? amount ?? null,
          currency,
          alreadyRefunded,
          stripeEventId: event.id,
        },
      },
    })
  );
  // Remember which PaymentIntent paid this order so charge.refunded resolves it. Stored only AFTER the
  // refund succeeded: a retry following a failed refund must still look like a NEW payment. (Unique
  // column: a conflict just means another order owns that id - the charge-metadata fallback resolves.)
  if (!outcome.hasPaymentIntent) {
    await withTenantContext(tenantId, (tx) =>
      tx.order.updateMany({ where: { id: orderId, tenantId, stripePaymentIntentId: null }, data: { stripePaymentIntentId: paymentIntentId } })
    ).catch((e) => logErr(`${tag}: could not store PaymentIntent on order ${orderId}:`, e));
  }
  payLog.warn(`${tag}: order ${orderId} was "${outcome.status}" when its payment landed - auto-refunded (refund=${refund.refundId ?? "existing"}).`);
  try {
    await sendLatePaymentAlertEmail({
      staffEmails: staff.emails,
      tenantName: staff.tenantName,
      orderId,
      orderStatus: outcome.status,
      outcome: "refunded",
      amount: refund.amount ?? amount,
      currency,
    });
  } catch (err) {
    logErr(`${tag}: late-payment staff alert failed for order ${orderId}:`, err);
  }
}
