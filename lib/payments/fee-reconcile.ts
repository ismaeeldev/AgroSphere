import type Stripe from "stripe";
import { Prisma } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";
import { getStripe } from "@/lib/stripe/client";
import { fromMinorUnits } from "@/lib/checkout/take-rate";
import { logErr, payLog } from "@/lib/payments/log-err";
import { planFeeReconciliation, platformNetMinor } from "@/lib/payments/stripe-fee";

// ============================================================================================
// Stripe fee pass-through, step 2: after the charge succeeded, read the ACTUAL Stripe fee
// (balance_transaction.fee) and make the application fee match it, so the platform nets zero on the order:
//   collected > actual -> refund the excess of the application fee to the company (POST /v1/application_fees/:id/refunds)
//   collected < actual -> recover the shortfall with a transfer reversal on the destination transfer
//                         (POST /v1/transfers/:id/reversals), ONLY when the shortfall is > 0
// Idempotent: Order.feeReconciledAt gates it, and both Stripe calls carry the key `<orderId>:fee-reconcile`.
// A Stripe/network failure records the variance on the order, leaves feeReconciledAt NULL and reports
// status "failed" so the caller retries (webhook retry / Inngest `order/fee-reconcile.v1`).
// Pure decision logic lives in lib/payments/stripe-fee.ts; every I/O edge is injectable for tests.
// ============================================================================================

export interface ChargeFeeFacts {
  chargeId: string;
  /** Charge currency, upper case. */
  currency: string;
  /** Actual Stripe fee in the CHARGE currency's minor units; null when the balance transaction is not available yet. */
  feeActualMinor: number | null;
  applicationFeeId: string | null;
  applicationFeeAmountMinor: number;
  applicationFeeRefundedMinor: number;
  transferId: string | null;
  transferAmountMinor: number;
  transferReversedMinor: number;
  /** Sum of transfer reversals created by this reconciliation (metadata.purpose = fee-reconcile) for the order. Optional: absent = 0. */
  priorReconcileReversedMinor?: number;
}

export interface FeeReconcileOrder {
  id: string;
  tenantId: string;
  currency: string;
  stripePaymentIntentId: string | null;
  applicationFeeAmount: number; // major units
  stripeFeeEstimateMinor: number | null;
  feeReconciledAt: Date | null;
}

export interface FeeReconcileDeps {
  loadOrder: (tenantId: string, orderId: string) => Promise<FeeReconcileOrder | null>;
  retrieveFacts: (paymentIntentId: string) => Promise<ChargeFeeFacts>;
  refundApplicationFee: (feeId: string, amountMinor: number, idempotencyKey: string, metadata: Record<string, string>) => Promise<void>;
  reverseTransfer: (transferId: string, amountMinor: number, idempotencyKey: string, metadata: Record<string, string>) => Promise<void>;
  saveReconciled: (o: FeeReconcileOrder, v: { actualMinor: number; finalFeeMinor: number; varianceMinor: number; at: Date }) => Promise<void>;
  saveVariance: (o: FeeReconcileOrder, v: { actualMinor: number | null; varianceMinor: number | null }) => Promise<void>;
  now?: () => Date;
}

export type FeeReconcileResult =
  | { status: "skipped"; reason: "order_not_found" | "no_payment_intent" }
  | { status: "already_reconciled" }
  | {
      status: "reconciled";
      action: "none" | "refund_excess" | "reverse_shortfall";
      actualMinor: number;
      collectedBefore: number;
      adjustedMinor: number;
      /** Shortfall that could not be recovered (transfer already reversed by a refund/dispute). The platform bears it. */
      unrecoveredMinor: number;
      platformNetMinor: number;
    }
  | { status: "failed"; retry: true; reason: string };

export function feeReconcileKey(orderId: string): string {
  return `${orderId}:fee-reconcile`;
}

export async function reconcileOrderStripeFee(tenantId: string, orderId: string, deps: FeeReconcileDeps): Promise<FeeReconcileResult> {
  const order = await deps.loadOrder(tenantId, orderId);
  if (!order) return { status: "skipped", reason: "order_not_found" };
  if (!order.stripePaymentIntentId) return { status: "skipped", reason: "no_payment_intent" };
  if (order.feeReconciledAt) return { status: "already_reconciled" };

  let facts: ChargeFeeFacts;
  try {
    facts = await deps.retrieveFacts(order.stripePaymentIntentId);
  } catch (err) {
    logErr(`[fee-reconcile] order=${orderId} could not read the charge:`, err);
    return { status: "failed", retry: true, reason: "retrieve_failed" };
  }
  if (facts.feeActualMinor == null) {
    return { status: "failed", retry: true, reason: "balance_transaction_not_ready" };
  }
  const actual = facts.feeActualMinor;
  // A shortfall already recovered by an earlier run of THIS reconciliation (Stripe call succeeded, DB save failed) counts as collected, so a replay
  // after Stripe's 24 h idempotency window cannot reverse the transfer a second time (A-015).
  const collected = Math.max(0, facts.applicationFeeAmountMinor - facts.applicationFeeRefundedMinor) + Math.max(0, facts.priorReconcileReversedMinor ?? 0);
  const plan = planFeeReconciliation(collected, actual);
  const meta = { orderId, tenantId, purpose: "fee-reconcile" };
  const key = feeReconcileKey(orderId);
  let adjusted = 0;
  let unrecovered = 0;

  try {
    if (plan.kind === "refund_excess") {
      if (!facts.applicationFeeId) throw new Error("no application fee object to refund");
      const amt = Math.min(plan.amountMinor, collected);
      await deps.refundApplicationFee(facts.applicationFeeId, amt, `${key}:refund:${amt}`, meta); // key carries the amount: a retry after it moved must not reuse a key with other params
      adjusted = amt;
    } else if (plan.kind === "reverse_shortfall") {
      if (!facts.transferId) throw new Error("no destination transfer to reverse");
      const room = Math.max(0, facts.transferAmountMinor - facts.transferReversedMinor);
      const amt = Math.min(plan.amountMinor, room);
      unrecovered = plan.amountMinor - amt;
      if (amt > 0) await deps.reverseTransfer(facts.transferId, amt, `${key}:reverse:${amt}`, meta);
      adjusted = amt;
    }
  } catch (err) {
    logErr(`[fee-reconcile] order=${orderId} Stripe adjustment failed (will retry):`, err);
    await deps.saveVariance(order, { actualMinor: actual, varianceMinor: actual - collected }).catch((e) => logErr(`[fee-reconcile] order=${orderId} variance save failed:`, e));
    return { status: "failed", retry: true, reason: "adjust_failed" };
  }

  // What the company ends up bearing for this charge.
  const finalFee = plan.kind === "refund_excess" ? collected - adjusted : collected + adjusted;
  await deps.saveReconciled(order, { actualMinor: actual, finalFeeMinor: finalFee, varianceMinor: actual - collected, at: (deps.now ?? (() => new Date()))() });
  if (unrecovered > 0) payLog.warn(`[fee-reconcile] order=${orderId}: ${unrecovered} minor units of the Stripe fee could not be recovered (transfer already reversed) - platform bears it.`);
  return {
    status: "reconciled",
    action: plan.kind,
    actualMinor: actual,
    collectedBefore: collected,
    adjustedMinor: adjusted,
    unrecoveredMinor: unrecovered,
    platformNetMinor: platformNetMinor(finalFee, actual),
  };
}

// ---- default (real) dependencies ----------------------------------------------------------

/** Pure: map an expanded Stripe Charge to the facts the reconciliation needs. Exported for tests. */
export function chargeToFacts(charge: Stripe.Charge): ChargeFeeFacts {
  const bt = charge.balance_transaction && typeof charge.balance_transaction !== "string" ? charge.balance_transaction : null;
  const cur = charge.currency.toUpperCase();
  let fee: number | null = null;
  if (bt) {
    if (bt.currency.toUpperCase() === cur) fee = bt.fee;
    else if (bt.exchange_rate && bt.exchange_rate > 0) fee = Math.round(bt.fee / bt.exchange_rate); // fee is in the settlement currency
  }
  const af = charge.application_fee && typeof charge.application_fee !== "string" ? charge.application_fee : null;
  const tr = charge.transfer && typeof charge.transfer !== "string" ? charge.transfer : null;
  return {
    chargeId: charge.id,
    currency: cur,
    feeActualMinor: fee,
    applicationFeeId: af?.id ?? (typeof charge.application_fee === "string" ? charge.application_fee : null),
    applicationFeeAmountMinor: af?.amount ?? 0,
    applicationFeeRefundedMinor: af?.amount_refunded ?? 0,
    transferId: tr?.id ?? (typeof charge.transfer === "string" ? charge.transfer : null),
    transferAmountMinor: tr?.amount ?? 0,
    transferReversedMinor: tr?.amount_reversed ?? 0,
    priorReconcileReversedMinor: (tr?.reversals?.data ?? []).filter((r) => r.metadata?.purpose === "fee-reconcile").reduce((s, r) => s + r.amount, 0),
  };
}

export const defaultFeeReconcileDeps: FeeReconcileDeps = {
  loadOrder: (tenantId, orderId) =>
    withTenantContext(tenantId, async (tx) => {
      const o = await tx.order.findFirst({
        where: { id: orderId, tenantId },
        select: { id: true, tenantId: true, currency: true, stripePaymentIntentId: true, applicationFeeAmount: true, stripeFeeEstimateMinor: true, feeReconciledAt: true },
      });
      return o ? { ...o, applicationFeeAmount: Number(o.applicationFeeAmount) } : null;
    }),
  retrieveFacts: async (paymentIntentId) => {
    const stripe = getStripe();
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
    const chargeId = typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id;
    if (!chargeId) throw new Error("PaymentIntent has no charge");
    // Expanded in ONE call (verified live: expand on charges.retrieve returns the balance transaction).
    const charge = await stripe.charges.retrieve(chargeId, { expand: ["balance_transaction", "application_fee", "transfer"] });
    return chargeToFacts(charge);
  },
  refundApplicationFee: async (feeId, amountMinor, key, metadata) => {
    await getStripe().applicationFees.createRefund(feeId, { amount: amountMinor, metadata }, { idempotencyKey: key });
  },
  reverseTransfer: async (transferId, amountMinor, key, metadata) => {
    await getStripe().transfers.createReversal(transferId, { amount: amountMinor, metadata }, { idempotencyKey: key });
  },
  saveReconciled: (o, v) =>
    withTenantContext(o.tenantId, async (tx) => {
      await tx.order.updateMany({
        where: { id: o.id, tenantId: o.tenantId, feeReconciledAt: null },
        data: {
          stripeFeeActualMinor: v.actualMinor,
          feeReconciledAt: v.at,
          feeVariance: new Prisma.Decimal(fromMinorUnits(v.varianceMinor, o.currency).toFixed(2)),
          applicationFeeAmount: new Prisma.Decimal(fromMinorUnits(v.finalFeeMinor, o.currency).toFixed(2)),
        },
      });
    }),
  saveVariance: (o, v) =>
    withTenantContext(o.tenantId, async (tx) => {
      await tx.order.updateMany({
        where: { id: o.id, tenantId: o.tenantId, feeReconciledAt: null },
        data: {
          stripeFeeActualMinor: v.actualMinor,
          feeVariance: v.varianceMinor == null ? null : new Prisma.Decimal(fromMinorUnits(v.varianceMinor, o.currency).toFixed(2)),
        },
      });
    }),
};

/** Convenience used by the webhook handler. Never throws: failures are returned (and an Inngest retry is enqueued by the caller). */
export async function reconcileOrderStripeFeeSafe(tenantId: string, orderId: string, deps: FeeReconcileDeps = defaultFeeReconcileDeps): Promise<FeeReconcileResult> {
  try {
    return await reconcileOrderStripeFee(tenantId, orderId, deps);
  } catch (err) {
    logErr(`[fee-reconcile] order=${orderId} unexpected failure:`, err);
    return { status: "failed", retry: true, reason: "unexpected" };
  }
}
