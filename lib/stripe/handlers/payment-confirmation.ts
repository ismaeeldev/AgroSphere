import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { transitionOrderStatus } from "@/lib/orders/state-machine";
import { fromMinorUnits } from "@/lib/checkout/take-rate";
import { redeemDiscountCode } from "@/lib/discounts/redemption";
import {
  sendOrderConfirmationEmail,
  sendOversoldStaffAlertEmail,
  sendLatePaymentAlertEmail,
} from "@/lib/notifications/order-confirmation";
import { issueRefund } from "@/lib/payments/issue-refund";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";

// Module 8.4 — `checkout.session.completed` handler (registered in lib/stripe/webhook-router.ts).
// Calls 6.5's transitionOrderStatus (which owns the atomic decrement / oversold branching) and 6.6's
// redeemDiscountCode on ONE withTenantContext transaction. No stock/status logic lives here.
// No tenant-status (suspension) check, by spec: the farmer already paid.

class NonRetryable extends Error {}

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
    console.error(`[payment-confirmation] ${event.id}: Session ${session.id} has no client_reference_id — nothing to confirm.`);
    return;
  }
  // Async payment methods: only a settled Session confirms an order.
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
    console.warn(
      `[payment-confirmation] ${event.id}: Session ${session.id} payment_status=${session.payment_status} — not confirming order ${orderId}.`
    );
    return;
  }
  const tenantId = await resolveOrderTenant(orderId);
  if (!tenantId) {
    console.error(`[payment-confirmation] ${event.id}: no Order ${orderId} for Session ${session.id} — ignoring.`);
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
        { status: string; discountId: string | null; customerId: string; stripePaymentIntentId: string | null }[]
      >`
        SELECT status::text AS status, "discountId", "customerId", "stripePaymentIntentId" FROM "Order"
        WHERE id = ${orderId} AND "tenantId" = ${tenantId} FOR UPDATE
      `;
      const order = locked[0];
      if (!order) return { kind: "skipped", reason: "order_not_found" };

      if (order.status !== "pending") {
        // Already processed (redelivery / second line of defence): no redemption, no decrement, no
        // notification. Confirmed/oversold go through 6.5's same-status no-op; later statuses
        // (processing, shipped, ...) mean it was long since confirmed.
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

      if (order.discountId) {
        const redemption = await redeemDiscountCode(order.discountId, order.customerId, orderId, tx);
        if (!redemption.success) {
          // DECISION: the farmer already paid the discounted amount via Stripe; never fail/roll back
          // or recharge. Complete at the charged price and log (platform-absorbed edge case).
          console.error(
            `[payment-confirmation] Discount ${order.discountId} exhausted (${redemption.reason}) before redemption for order ${orderId} — proceeding without redemption.`
          );
        }
      }

      const result = await transitionOrderStatus(orderId, "payment_confirmed", { initiator: "system", tenantId }, tx);
      if (!result.success) throw new NonRetryable(`transition failed for order ${orderId}: ${result.error}`);

      if (paymentIntentId) {
        await tx.order.updateMany({ where: { id: orderId, tenantId }, data: { stripePaymentIntentId: paymentIntentId } });
      }
      // 8.2 creates the Order with tax 0 and a pre-tax total (Stripe Tax is added on the Session):
      // record what was actually charged so Order.total/tax reconcile with Session.amount_total.
      if (typeof session.amount_total === "number" && typeof session.total_details?.amount_tax === "number") {
        const cur = (session.currency ?? "usd").toUpperCase();
        await tx.order.updateMany({
          where: { id: orderId, tenantId },
          data: {
            tax: fromMinorUnits(session.total_details.amount_tax, cur).toFixed(2),
            total: fromMinorUnits(session.amount_total, cur).toFixed(2),
          },
        });
      }
      // Payment is taken: clear the purchased lines from the customer's cart (7.6 handoff).
      const items = await tx.orderItem.findMany({ where: { orderId }, select: { productId: true } });
      await tx.cartItem.deleteMany({
        where: { productId: { in: items.map((i) => i.productId) }, cart: { tenantId, customerId: order.customerId } },
      });
      // Module 12.3: bundle purchases clear their BundleCartItem lines the same way.
      const bundleIds = (await tx.orderItem.findMany({ where: { orderId, bundleId: { not: null } }, select: { bundleId: true }, distinct: ["bundleId"] }))
        .map((i) => i.bundleId as string);
      if (bundleIds.length > 0) {
        await tx.bundleCartItem.deleteMany({ where: { bundleId: { in: bundleIds }, cart: { tenantId, customerId: order.customerId } } });
      }
      return { kind: "done", status: result.status ?? "payment_confirmed", changed: result.changed === true };
    });
  } catch (err) {
    if (err instanceof NonRetryable) {
      // Retrying cannot help (e.g. order cancelled before payment landed) — surface loudly, ack.
      console.error(
        `[payment-confirmation] ${event.id}: ${err.message} (payment captured — needs manual review, e.g. refund).`
      );
      return;
    }
    throw err; // transient: Inngest retries; the whole tx rolled back (incl. discount redemption)
  }

  if (outcome.kind === "late_payment") {
    await handleLatePayment({ event, session, orderId, tenantId, paymentIntentId, outcome });
    return;
  }
  if (outcome.kind === "skipped") {
    console.error(`[payment-confirmation] ${event.id}: order ${orderId} ${outcome.reason}.`);
    return;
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
          customer: { select: { email: true, name: true } },
          tenant: { select: { name: true } },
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
    try {
      await sendOrderConfirmationEmail({
        orderId,
        customerEmail: o.customer.email,
        customerName: o.customer.name,
        tenantName: o.tenant.name,
        oversold,
        currency: o.currency,
        items: o.items.map((i) => ({ name: i.name, price: Number(i.price), quantity: i.quantity })),
        subtotal: Number(o.subtotal),
        discountAmount: Number(o.discountAmount),
        tax: Number(o.tax),
        total: Number(o.total),
        shippingAddress: (o.shippingAddress ?? {}) as Record<string, unknown>,
        invoicePdfUrl: undefined, // SRS 3.14.3 integration point
      });
    } catch (err) {
      // TODO Module 14.2: Sentry.captureException
      console.error(`[payment-confirmation] confirmation email failed for order ${orderId}:`, err);
    }
    if (oversold) {
      try {
        await sendOversoldStaffAlertEmail({
          staffEmails: ctx.staff.map((s) => s.email),
          tenantName: o.tenant.name,
          orderId,
        });
      } catch (err) {
        console.error(`[payment-confirmation] oversold staff alert failed for order ${orderId}:`, err);
      }
    }
  } catch (err) {
    console.error(`[payment-confirmation] notification context load failed for order ${orderId}:`, err);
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
    console.log(`${tag}: order ${orderId} is "${outcome.status}" but this payment was already confirmed earlier - nothing to do.`);
    return;
  }
  if (!paymentIntentId) {
    console.error(`${tag}: Session ${session.id} settled with no PaymentIntent for ${outcome.status} order ${orderId} - nothing to refund.`);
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
    console.log(`${tag}: late payment for Session ${session.id} already refunded - skipping (redelivery).`);
    return;
  }

  const currency = (session.currency ?? "usd").toUpperCase();
  const refund = await issueRefund({
    tenantId,
    orderId,
    amount: "full",
    initiatedBy: "system",
    paymentCaptured: { paymentIntentId },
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
    console.error(`${tag}: AUTO-REFUND FAILED for order ${orderId} (${outcome.status}): ${refund.error} - ${refund.message}`);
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
      }).catch((e) => console.error(`${tag}: refund-failed alert email failed:`, e));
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
    ).catch((e) => console.error(`${tag}: could not store PaymentIntent on order ${orderId}:`, e));
  }
  console.warn(`${tag}: order ${orderId} was "${outcome.status}" when its payment landed - auto-refunded (refund=${refund.refundId ?? "existing"}).`);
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
    console.error(`${tag}: late-payment staff alert failed for order ${orderId}:`, err);
  }
}
