import { getStripe } from "@/lib/stripe/client";

// Disputes on destination charges: "Stripe debits dispute amounts and fees from your platform account"
// (docs.stripe.com/connect/destination-charges, Handle disputes). AgroSphere must not lose money on payments, so a
// LOST dispute (disputed amount + Stripe's dispute fee, 15 USD in the US) is recovered from the company with a
// transfer reversal on the destination transfer. The reversal is capped at what is still reversible on the transfer
// (a refund may already have reversed part of it). Idempotent via the key below. Won disputes recover nothing.

export function planDisputeRecovery(input: { disputeAmountMinor: number; disputeFeeMinor: number; transferAmountMinor: number; transferReversedMinor: number }): {
  wantedMinor: number;
  reverseMinor: number;
  unrecoveredMinor: number;
} {
  const wanted = Math.max(0, Math.round(input.disputeAmountMinor)) + Math.max(0, Math.round(input.disputeFeeMinor));
  const room = Math.max(0, Math.round(input.transferAmountMinor) - Math.round(input.transferReversedMinor));
  const reverse = Math.min(wanted, room);
  return { wantedMinor: wanted, reverseMinor: reverse, unrecoveredMinor: wanted - reverse };
}

export function disputeRecoveryKey(orderId: string, disputeId: string): string {
  return `${orderId}:dispute-recover:${disputeId}`;
}

export interface DisputeRecoveryArgs {
  paymentIntentId: string;
  orderId: string;
  disputeId: string;
  disputeAmountMinor: number;
  disputeFeeMinor: number;
}

export async function recoverLostDisputeFromCompany(a: DisputeRecoveryArgs): Promise<{ reversedMinor: number; unrecoveredMinor: number }> {
  const stripe = getStripe();
  const pi = await stripe.paymentIntents.retrieve(a.paymentIntentId);
  const chargeId = typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id;
  if (!chargeId) return { reversedMinor: 0, unrecoveredMinor: a.disputeAmountMinor + a.disputeFeeMinor };
  const charge = await stripe.charges.retrieve(chargeId, { expand: ["transfer"] });
  const tr = charge.transfer && typeof charge.transfer !== "string" ? charge.transfer : null;
  if (!tr) return { reversedMinor: 0, unrecoveredMinor: a.disputeAmountMinor + a.disputeFeeMinor };
  const plan = planDisputeRecovery({ disputeAmountMinor: a.disputeAmountMinor, disputeFeeMinor: a.disputeFeeMinor, transferAmountMinor: tr.amount, transferReversedMinor: tr.amount_reversed });
  if (plan.reverseMinor > 0) {
    await stripe.transfers.createReversal(
      tr.id,
      { amount: plan.reverseMinor, metadata: { orderId: a.orderId, disputeId: a.disputeId, purpose: "dispute-recovery" } },
      { idempotencyKey: disputeRecoveryKey(a.orderId, a.disputeId) }
    );
  }
  return { reversedMinor: plan.reverseMinor, unrecoveredMinor: plan.unrecoveredMinor };
}
