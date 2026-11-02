import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { transitionOrderStatus } from "@/lib/orders/state-machine";
import { fromMinorUnits } from "@/lib/checkout/take-rate";
import { getStripe } from "@/lib/stripe/client";
import { sendDisputeEmail } from "@/lib/notifications/refunds-disputes";

// ============================================================================================
// Module 8.5 (SRS 5.2.2) — charge.dispute.created / .updated / .closed (registered in
// lib/stripe/webhook-router.ts). Populates exactly the four Order fields Module 6.6's Finance
// dispute log reads: disputeReason, disputeEvidenceDueBy (<- evidence_details.due_by),
// disputeAmount, disputeOutcome (set on .closed only). The platform's role is visibility, not
// responding on the tenant's behalf. Tenant.stripeReserveTier is deliberately not touched.
//
// Idempotent beyond 8.3's event-id dedup: the row is locked FOR UPDATE; the audit row + email fire
// only on the first "opened" / first "closed" for the order; a late `.updated` never clears an
// outcome; `.updated` before `.created` (reordering) still populates the fields and opens it.
// Order.status: -> `disputed` via 6.5's gate (system initiator) when legal from the current status
// (payment_confirmed/processing/shipped/delivered); otherwise the dispute fields are still recorded
// and the status is left alone. `.closed` leaves status `disputed` and sets disputeOutcome (the
// Finance revenue predicate already counts a won dispute and excludes a lost one).
// ============================================================================================

export interface DisputeHandlerDeps {
  /** payment_intent id of a charge, when the dispute payload lacks it. */
  paymentIntentOfCharge: (chargeId: string, stripeAccount?: string) => Promise<string | null>;
  sendEmail: typeof sendDisputeEmail;
}

async function defaultPaymentIntentOfCharge(chargeId: string, stripeAccount?: string): Promise<string | null> {
  const c = await getStripe().charges.retrieve(chargeId, undefined, stripeAccount ? { stripeAccount } : undefined);
  return typeof c.payment_intent === "string" ? c.payment_intent : (c.payment_intent?.id ?? null);
}

/** won / lost from the dispute's resolved status. warning_closed = an inquiry closed with no chargeback. */
export function disputeOutcomeOf(status: string): "won" | "lost" | null {
  if (status === "won" || status === "warning_closed") return "won";
  if (status === "lost") return "lost";
  return null;
}

export async function processDispute(event: Stripe.Event, deps: DisputeHandlerDeps): Promise<void> {
  const dispute = event.data.object as Stripe.Dispute;
  const tag = `[dispute-webhook] ${event.id} ${event.type} dispute=${dispute.id}`;

  let pi = typeof dispute.payment_intent === "string" ? dispute.payment_intent : (dispute.payment_intent?.id ?? null);
  const chargeId = typeof dispute.charge === "string" ? dispute.charge : dispute.charge?.id;
  if (!pi && chargeId) pi = await deps.paymentIntentOfCharge(chargeId, event.account ?? undefined);
  if (!pi) {
    console.error(`${tag}: cannot determine the PaymentIntent - ignoring (acked).`);
    return;
  }
  const rows = await prisma.$queryRaw<{ order_id: string; tenant_id: string }[]>`
    SELECT * FROM get_order_by_payment_intent(${pi})
  `;
  const located = rows[0];
  if (!located) {
    console.error(`${tag}: no Order for PaymentIntent ${pi} - ignoring (acked).`);
    return;
  }
  const orderId = located.order_id;
  const tenantId = located.tenant_id;

  const isClosed = event.type === "charge.dispute.closed";
  const outcome = isClosed ? disputeOutcomeOf(dispute.status) : null;
  if (isClosed && !outcome) {
    console.warn(`${tag}: closed event with unresolved status "${dispute.status}" - outcome not set.`);
  }
  const dueBy = dispute.evidence_details?.due_by ? new Date(dispute.evidence_details.due_by * 1000) : null;

  const result = await withTenantContext(tenantId, async (tx) => {
    const locked = await tx.$queryRaw<
      { status: string; disputeReason: string | null; disputeOutcome: string | null; currency: string; tenantName: string }[]
    >`
      SELECT o.status::text AS status, o."disputeReason", o."disputeOutcome"::text AS "disputeOutcome", o.currency,
             (SELECT t.name FROM "Tenant" t WHERE t.id = o."tenantId") AS "tenantName"
      FROM "Order" o WHERE o.id = ${orderId} AND o."tenantId" = ${tenantId} FOR UPDATE
    `;
    const order = locked[0];
    if (!order) return null;

    const amount = fromMinorUnits(dispute.amount, order.currency);
    const firstOpen = order.disputeReason === null && order.disputeOutcome === null;
    const alreadyClosed = order.disputeOutcome !== null;

    await tx.order.updateMany({
      where: { id: orderId, tenantId },
      data: {
        disputeReason: dispute.reason ?? order.disputeReason,
        disputeAmount: amount,
        // Refresh the deadline whenever Stripe supplies one (and it can change on .updated).
        ...(dueBy ? { disputeEvidenceDueBy: dueBy } : {}),
        ...(outcome && !alreadyClosed ? { disputeOutcome: outcome } : {}),
      },
    });

    let statusNote = "unchanged";
    if (!alreadyClosed && !isClosed) {
      const t = await transitionOrderStatus(orderId, "disputed", { initiator: "system", tenantId }, tx);
      statusNote = t.success ? (t.changed ? "disputed" : order.status) : `kept_${order.status}`;
    }

    const wroteOpen = !isClosed && firstOpen;
    const wroteClosed = isClosed && outcome !== null && !alreadyClosed;
    if (wroteOpen || wroteClosed) {
      await tx.auditLog.create({
        data: {
          actorUserId: null,
          actorNameSnapshot: "stripe",
          tenantId,
          action: wroteOpen ? AUDIT_ACTIONS.ORDER_DISPUTE_OPENED : AUDIT_ACTIONS.ORDER_DISPUTE_CLOSED,
          targetType: "Order",
          targetId: orderId,
          metadata: {
            disputeId: dispute.id,
            reason: dispute.reason,
            amount,
            currency: order.currency,
            evidenceDueBy: dueBy?.toISOString() ?? null,
            ...(wroteClosed ? { outcome } : {}),
            stripeEventId: event.id,
          },
        },
      });
    }
    const staff =
      wroteOpen || wroteClosed
        ? await tx.user.findMany({
            where: { tenantId, roles: { hasSome: ["tenant_owner", "tenant_admin", "finance_manager"] } },
            select: { email: true },
          })
        : [];
    return { wroteOpen, wroteClosed, statusNote, amount, currency: order.currency, tenantName: order.tenantName, staff };
  });

  if (!result) {
    console.error(`${tag}: order ${orderId} vanished - ignoring.`);
    return;
  }
  console.log(
    `${tag}: order=${orderId} tenant=${tenantId} status=${result.statusNote} outcome=${outcome ?? "-"} dueBy=${dueBy?.toISOString() ?? "-"} opened=${result.wroteOpen} closed=${result.wroteClosed}`
  );

  if (result.wroteOpen || result.wroteClosed) {
    try {
      await deps.sendEmail({
        staffEmails: result.staff.map((s) => s.email),
        tenantName: result.tenantName,
        orderId,
        kind: result.wroteOpen ? "opened" : (outcome as "won" | "lost"),
        amount: result.amount,
        currency: result.currency,
        reason: dispute.reason ?? null,
        evidenceDueBy: dueBy,
      });
    } catch (err) {
      // TODO Module 14.2: Sentry.captureException
      console.error(`${tag}: staff email failed for order ${orderId}:`, err);
    }
  }
}

export async function handleDisputeWebhook(event: Stripe.Event): Promise<void> {
  await processDispute(event, { paymentIntentOfCharge: defaultPaymentIntentOfCharge, sendEmail: sendDisputeEmail });
}
