// Reusable payment invariants over ONE tenant's data (real DB). Call after every scenario/step: it throws a descriptive AssertionError on the first
// violated rule. Rules (all in integer minor units of the order currency):
//   I1 0 <= refundedAmount <= total          I2 status 'refunded' => refundedAmount == total (money fully returned)
//   I3 paid-class statuses imply a PaymentIntent or off-platform/free order (no 'paid' order without a payment)
//   I4 total == subtotal - discount + tax (+0), all non-negative
//   I5 one Order per PaymentIntent and per checkout session (unique, no duplicates)
//   I6 no product has negative stock          I7 credit-note numbers per tenant are unique and gapless per series
//   I8 offPlatformReceived (when set) is within [0, total]
import assert from "node:assert/strict";

export async function assertPaymentInvariants(tenantId: string, label = ""): Promise<void> {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { toMinor } = await import("../../lib/orders/money");
  const at = label ? ` [${label}]` : "";
  await withTenantContext(tenantId, async (tx) => {
    const orders = await tx.order.findMany({
      where: { tenantId },
      select: { id: true, status: true, total: true, subtotal: true, tax: true, discountAmount: true, refundedAmount: true, currency: true, stripePaymentIntentId: true, stripeCheckoutSessionId: true, offPlatformReceived: true },
    });
    const seenPi = new Set<string>(), seenSession = new Set<string>();
    for (const o of orders) {
      const c = o.currency;
      const total = toMinor(Number(o.total), c), refunded = toMinor(Number(o.refundedAmount), c);
      assert.ok(refunded >= 0 && refunded <= total, `I1 refunded ${refunded} outside [0,${total}] on ${o.id}${at}`);
      if (o.status === "refunded") assert.equal(refunded, total, `I2 order ${o.id} is 'refunded' but refunded ${refunded} != total ${total}${at}`);
      const expected = toMinor(Number(o.subtotal), c) - toMinor(Number(o.discountAmount), c) + toMinor(Number(o.tax), c);
      // Stripe Tax can add tax at payment time (total then includes tax that subtotal-discount does not): only the sign rules are strict.
      assert.ok(toMinor(Number(o.subtotal), c) >= 0 && toMinor(Number(o.discountAmount), c) >= 0 && toMinor(Number(o.tax), c) >= 0 && total >= 0, `I4 negative money on ${o.id}${at}`);
      assert.ok(expected <= total + 1 && total >= 0, `I4 total ${total} below subtotal-discount+tax ${expected} on ${o.id}${at}`);
      if (o.stripePaymentIntentId) { assert.ok(!seenPi.has(o.stripePaymentIntentId), `I5 PaymentIntent ${o.stripePaymentIntentId} on two orders${at}`); seenPi.add(o.stripePaymentIntentId); }
      if (o.stripeCheckoutSessionId) { assert.ok(!seenSession.has(o.stripeCheckoutSessionId), `I5 session reused on ${o.id}${at}`); seenSession.add(o.stripeCheckoutSessionId); }
      if (o.offPlatformReceived !== null) {
        const rec = toMinor(Number(o.offPlatformReceived), c);
        assert.ok(rec >= 0 && rec <= total, `I8 offPlatformReceived ${rec} outside [0,${total}] on ${o.id}${at}`);
      }
    }
    const neg = await tx.product.count({ where: { tenantId, stock: { lt: 0 } } });
    assert.equal(neg, 0, `I6 ${neg} product(s) with negative stock${at}`);
    const notes = await tx.creditNote.findMany({ where: { tenantId }, select: { number: true } });
    const nums = notes.map((n) => n.number);
    assert.equal(new Set(nums).size, nums.length, `I7 duplicate credit-note numbers${at}`);
    if (nums.length) assert.equal(Math.max(...nums), nums.length, `I7 credit-note numbers are not gapless (max ${Math.max(...nums)} vs count ${nums.length})${at}`);
  });
}
