// audit-a A-015: fee reconcile replay after Stripe's 24 h idempotency window must not reverse the transfer twice. Pure (fake deps), no DB.
// Run: npx tsx --env-file=.env.local tests/audit/audit-a-fee-reconcile.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { reconcileOrderStripeFee, chargeToFacts, type FeeReconcileDeps, type ChargeFeeFacts } from "../../lib/payments/fee-reconcile";

const order = { id: "o1", tenantId: "t1", currency: "USD", stripePaymentIntentId: "pi_1", applicationFeeAmount: 3.2, stripeFeeEstimateMinor: 320, feeReconciledAt: null };

describe("A-015 fee reconcile replay", () => {
  it("chargeToFacts sums prior fee-reconcile reversals only", () => {
    const f = chargeToFacts({
      id: "ch", currency: "usd", balance_transaction: { currency: "usd", fee: 470 }, application_fee: { id: "fee_1", amount: 320, amount_refunded: 0 },
      transfer: { id: "tr_1", amount: 9680, amount_reversed: 200, reversals: { data: [{ amount: 150, metadata: { purpose: "fee-reconcile" } }, { amount: 50, metadata: { purpose: "dispute" } }] } },
    } as never);
    assert.equal(f.priorReconcileReversedMinor, 150);
  });
  it("replay after the first reversal succeeded but the DB save failed (key expired): no second reversal, order ends reconciled", async () => {
    const reversals: number[] = [];
    let saved: { finalFeeMinor: number } | null = null;
    const facts = (): ChargeFeeFacts => ({
      chargeId: "ch", currency: "USD", feeActualMinor: 470, applicationFeeId: "fee_1", applicationFeeAmountMinor: 320, applicationFeeRefundedMinor: 0,
      transferId: "tr_1", transferAmountMinor: 9680, transferReversedMinor: reversals.reduce((a, b) => a + b, 0), priorReconcileReversedMinor: reversals.reduce((a, b) => a + b, 0),
    });
    let failSave = true;
    const deps: FeeReconcileDeps = {
      loadOrder: async () => order, retrieveFacts: async () => facts(), refundApplicationFee: async () => {},
      reverseTransfer: async (_t, amt) => { reversals.push(amt); },
      saveReconciled: async (_o, v) => { if (failSave) throw new Error("db down"); saved = v; }, saveVariance: async () => {},
    };
    await assert.rejects(() => reconcileOrderStripeFee("t1", "o1", deps));
    assert.deepEqual(reversals, [150]);
    failSave = false;
    const r = await reconcileOrderStripeFee("t1", "o1", deps); // 25 h later: Stripe would execute a NEW reversal
    assert.deepEqual(reversals, [150], "no second reversal");
    assert.equal(r.status, "reconciled");
    assert.equal((saved as unknown as { finalFeeMinor: number }).finalFeeMinor, 470);
  });
});
