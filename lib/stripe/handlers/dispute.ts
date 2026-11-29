import { createHash } from "node:crypto";
import type Stripe from "stripe";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import type { OrderStatus } from "@prisma/client";
import { transitionOrderStatus, restoreOrderAfterDisputeWon } from "@/lib/orders/state-machine";
import { fromMinorUnits } from "@/lib/checkout/take-rate";
import { getStripe } from "@/lib/stripe/client";
import { sendDisputeEmail, type DisputeEmailParams } from "@/lib/notifications/refunds-disputes";
import { enqueueEmailInTx, deliverQueuedEmailNow } from "@/lib/notifications/outbox";
import { recoverLostDisputeFromCompany } from "@/lib/payments/dispute-recovery";
import { eventAccountMatchesTenant } from "@/lib/payments/connect-guard";
import { payLog } from "@/lib/payments/log-err";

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
  accountMatchesTenant?: (tenantId: string, eventAccount: string | null | undefined) => Promise<boolean>;
  /** Lost dispute: recover amount + dispute fee from the company (transfer reversal). Default: lib/payments/dispute-recovery.ts. */
  recoverLostDispute?: typeof recoverLostDisputeFromCompany;
}

/** Dispute fee (minor units) from the dispute's balance transactions, when Stripe included them. */
export function disputeFeeMinor(dispute: Stripe.Dispute): number {
  const bts = (dispute as unknown as { balance_transactions?: { fee?: number }[] }).balance_transactions ?? [];
  return bts.reduce((sum, bt) => sum + (typeof bt.fee === "number" ? bt.fee : 0), 0);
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
    payLog.error(`${tag}: cannot determine the PaymentIntent - ignoring (acked).`);
    return;
  }
  const rows = await prisma.$queryRaw<{ order_id: string; tenant_id: string }[]>`
    SELECT * FROM get_order_by_payment_intent(${pi})
  `;
  const located = rows[0];
  if (!located) {
    payLog.error(`${tag}: no Order for PaymentIntent ${pi} - ignoring (acked).`);
    return;
  }
  const orderId = located.order_id;
  const tenantId = located.tenant_id;
  const accountOk = deps.accountMatchesTenant ?? eventAccountMatchesTenant;
  if (!(await accountOk(tenantId, event.account))) {
    payLog.error(`${tag}: event account does not belong to order ${orderId}'s tenant - ignoring (acked).`);
    return;
  }

  const isClosed = event.type === "charge.dispute.closed";
  const outcome = isClosed ? disputeOutcomeOf(dispute.status) : null;
  if (isClosed && !outcome) {
    payLog.warn(`${tag}: closed event with unresolved status "${dispute.status}" - outcome not set.`);
  }
  const dueBy = dispute.evidence_details?.due_by ? new Date(dispute.evidence_details.due_by * 1000) : null;

  const result = await withTenantContext(tenantId, async (tx) => {
    const locked = await tx.$queryRaw<
      { status: string; disputeReason: string | null; disputeOutcome: string | null; currency: string; tenantName: string; refundedAmount: Prisma.Decimal; total: Prisma.Decimal }[]
    >`
      SELECT o.status::text AS status, o."disputeReason", o."disputeOutcome"::text AS "disputeOutcome", o.currency, o."refundedAmount", o.total,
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
    let preDisputeStatus: string | null = null;
    // A LOST dispute must also put the order into `disputed` when it never got there (.closed arrived
    // before .created, or the open event could not transition): Finance counts lost disputes only on
    // disputed orders. Won/other closes leave a non-disputed order alone.
    if (!alreadyClosed && (!isClosed || (outcome === "lost" && order.status !== "disputed"))) {
      const t = await transitionOrderStatus(orderId, "disputed", { initiator: "system", tenantId }, tx);
      statusNote = t.success ? (t.changed ? "disputed" : order.status) : `kept_${order.status}`;
      preDisputeStatus = t.success && t.changed ? order.status : null;
    }

    // Won (or warning_closed) dispute: return a still-`disputed` order to the status recorded when
    // the dispute opened, so staff can resume fulfilment. A lost dispute stays `disputed`.
    const fullyRefunded = Number(order.total) > 0 && Number(order.refundedAmount) >= Number(order.total);
    if (isClosed && outcome === "won" && !alreadyClosed && order.status === "disputed" && fullyRefunded) {
      // The customer was fully refunded while the dispute was open (the refund webhook deliberately
      // left it `disputed`): winning must not resurrect a fulfilable order. It is `refunded`.
      const upd = await tx.order.updateMany({ where: { id: orderId, tenantId, status: "disputed" }, data: { status: "refunded" } });
      if (upd.count === 1) {
        statusNote = "refunded_after_dispute_won";
        await tx.auditLog.create({
          data: { actorNameSnapshot: "stripe", tenantId, action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED, targetType: "Order", targetId: orderId, metadata: { from: "disputed", to: "refunded", requested: "refunded", reason: "dispute_won_after_full_refund" } },
        });
      }
    } else if (isClosed && outcome === "won" && !alreadyClosed && order.status === "disputed") {
      const opened = await tx.auditLog.findFirst({
        where: { tenantId, targetType: "Order", targetId: orderId, action: AUDIT_ACTIONS.ORDER_DISPUTE_OPENED },
        orderBy: { createdAt: "desc" },
        select: { metadata: true },
      });
      const prev = (opened?.metadata as { preDisputeStatus?: string } | null)?.preDisputeStatus;
      if (prev && ["payment_confirmed", "processing", "shipped", "delivered"].includes(prev)) {
        const r = await restoreOrderAfterDisputeWon(tx, orderId, tenantId, prev as OrderStatus);
        statusNote = r.success ? `restored_${prev}` : `restore_failed:${r.error}`;
      } else {
        statusNote = "disputed_won_no_prev_status";
      }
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
            ...(wroteClosed
              ? {
                  outcome,
                  // Destination charge: the platform account is debited the disputed amount plus the
                  // fee when lost; the loss is then recovered from the company with a transfer reversal (lib/payments/dispute-recovery.ts).
                  feeAmount: fromMinorUnits(disputeFeeMinor(dispute), order.currency),
                  lossAmount: outcome === "lost" ? amount + fromMinorUnits(disputeFeeMinor(dispute), order.currency) : 0,
                  liability: outcome === "lost" ? "company_via_transfer_reversal" : "none",
                }
              : {}),
            ...(wroteOpen && preDisputeStatus ? { preDisputeStatus } : {}),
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
    // Email goes through the outbox INSIDE this transaction so it cannot be lost after commit.
    let notify: null | { dedupeKey: string; payload: DisputeEmailParams } = null;
    if (wroteOpen || wroteClosed) {
      const kind = wroteOpen ? "opened" : (outcome as "won" | "lost");
      const payload: DisputeEmailParams = {
        staffEmails: staff.map((x) => x.email),
        tenantName: order.tenantName,
        orderId,
        kind,
        amount,
        currency: order.currency,
        reason: dispute.reason ?? null,
        evidenceDueBy: dueBy,
      };
      const dedupeKey = `dispute-email:${orderId}:${createHash("sha1").update(dispute.id).digest("hex").slice(0, 16)}:${kind}`;
      await enqueueEmailInTx(tx, { tenantId, kind: "dispute_email", dedupeKey, payload: JSON.parse(JSON.stringify(payload)) as Prisma.InputJsonValue });
      notify = { dedupeKey, payload };
    }
    return { wroteOpen, wroteClosed, statusNote, amount, currency: order.currency, tenantName: order.tenantName, staff, notify };
  });

  if (!result) {
    payLog.error(`${tag}: order ${orderId} vanished - ignoring.`);
    return;
  }
  payLog.info(
    `${tag}: order=${orderId} tenant=${tenantId} status=${result.statusNote} outcome=${outcome ?? "-"} dueBy=${dueBy?.toISOString() ?? "-"} opened=${result.wroteOpen} closed=${result.wroteClosed}`
  );

  // Lost dispute: Stripe debited the PLATFORM (amount + dispute fee); pass that cost to the company. Runs on every
  // delivery of the closed event (idempotent by key), so a failed first attempt is healed by the webhook retry.
  if (isClosed && outcome === "lost") {
    const recover = deps.recoverLostDispute ?? recoverLostDisputeFromCompany;
    const r = await recover({ paymentIntentId: pi, orderId, disputeId: dispute.id, disputeAmountMinor: dispute.amount, disputeFeeMinor: disputeFeeMinor(dispute) });
    payLog.info(`${tag}: lost dispute recovered from the company: reversed=${r.reversedMinor} unrecovered=${r.unrecoveredMinor} (minor units).`);
  }

  if (result.notify) {
    await deliverQueuedEmailNow(tenantId, result.notify.dedupeKey, (payload) => {
      const p = payload as Omit<DisputeEmailParams, "evidenceDueBy"> & { evidenceDueBy: string | null };
      return deps.sendEmail({ ...p, evidenceDueBy: p.evidenceDueBy ? new Date(p.evidenceDueBy) : null });
    });
  }
}

export async function handleDisputeWebhook(event: Stripe.Event): Promise<void> {
  await processDispute(event, { paymentIntentOfCharge: defaultPaymentIntentOfCharge, sendEmail: sendDisputeEmail });
}
