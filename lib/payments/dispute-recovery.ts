import { getStripe } from "@/lib/stripe/client";

// Disputes on destination charges: "Stripe debits dispute amounts and fees from your platform account"
// (docs.stripe.com/connect/destination-charges, Handle disputes). AgroSphere must not lose money on payments, so a
// LOST dispute (disputed amount + Stripe's dispute fee, 15 USD in the US) is recovered from the company with a
// transfer reversal on the destination transfer. The reversal is capped at what is still reversible on the transfer
// (a refund may already have reversed part of it). Idempotent via the key below. Won disputes recover nothing.

export function planDisputeRecovery(input: { disputeAmountMinor: number; disputeFeeMinor: number; transferAmountMinor: number; transferReversedMinor: number; alreadyRecoveredMinor?: number }): {
  wantedMinor: number;
  reverseMinor: number;
  unrecoveredMinor: number;
} {
  const wanted = Math.max(0, Math.round(input.disputeAmountMinor)) + Math.max(0, Math.round(input.disputeFeeMinor));
  const room = Math.max(0, Math.round(input.transferAmountMinor) - Math.round(input.transferReversedMinor));
  // PAY-6: what an earlier run already reversed for THIS dispute counts as recovered, so a replay never reverses twice.
  const already = Math.min(wanted, Math.max(0, Math.round(input.alreadyRecoveredMinor ?? 0)));
  const reverse = Math.min(wanted - already, room);
  return { wantedMinor: wanted, reverseMinor: reverse, unrecoveredMinor: wanted - already - reverse };
}

/** PAY-6: the key carries the amount (and what was recovered before), so the same key can never be re-sent with different parameters. */
export function disputeRecoveryKey(orderId: string, disputeId: string, alreadyMinor = 0, amountMinor = 0): string {
  return `${orderId}:dispute-recover:${disputeId}:${alreadyMinor}:${amountMinor}`;
}

export interface DisputeRecoveryArgs {
  paymentIntentId: string;
  orderId: string;
  disputeId: string;
  disputeAmountMinor: number;
  disputeFeeMinor: number;
}

/** Sum of the reversals this dispute's recovery already made on the transfer (metadata purpose + disputeId), paging through all of them. */
async function alreadyRecoveredMinor(stripe: ReturnType<typeof getStripe>, transferId: string, disputeId: string): Promise<number> {
  let total = 0;
  let startingAfter: string | undefined;
  for (let page = 0; page < 20; page++) {
    const res = await stripe.transfers.listReversals(transferId, { limit: 100, ...(startingAfter ? { starting_after: startingAfter } : {}) });
    for (const r of res.data) if (r.metadata?.purpose === "dispute-recovery" && r.metadata?.disputeId === disputeId) total += r.amount;
    if (!res.has_more || res.data.length === 0) break;
    startingAfter = res.data[res.data.length - 1].id;
  }
  return total;
}

export async function recoverLostDisputeFromCompany(a: DisputeRecoveryArgs, stripeClient?: ReturnType<typeof getStripe>): Promise<{ reversedMinor: number; unrecoveredMinor: number }> {
  const stripe = stripeClient ?? getStripe();
  const pi = await stripe.paymentIntents.retrieve(a.paymentIntentId);
  const chargeId = typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id;
  if (!chargeId) return { reversedMinor: 0, unrecoveredMinor: a.disputeAmountMinor + a.disputeFeeMinor };
  const charge = await stripe.charges.retrieve(chargeId, { expand: ["transfer"] });
  const tr = charge.transfer && typeof charge.transfer !== "string" ? charge.transfer : null;
  if (!tr) return { reversedMinor: 0, unrecoveredMinor: a.disputeAmountMinor + a.disputeFeeMinor };
  const already = await alreadyRecoveredMinor(stripe, tr.id, a.disputeId);
  const plan = planDisputeRecovery({ disputeAmountMinor: a.disputeAmountMinor, disputeFeeMinor: a.disputeFeeMinor, transferAmountMinor: tr.amount, transferReversedMinor: tr.amount_reversed, alreadyRecoveredMinor: already });
  if (plan.reverseMinor > 0) {
    await stripe.transfers.createReversal(
      tr.id,
      { amount: plan.reverseMinor, metadata: { orderId: a.orderId, disputeId: a.disputeId, purpose: "dispute-recovery" } },
      { idempotencyKey: disputeRecoveryKey(a.orderId, a.disputeId, already, plan.reverseMinor) }
    );
  }
  return { reversedMinor: already + plan.reverseMinor, unrecoveredMinor: plan.unrecoveredMinor };
}
