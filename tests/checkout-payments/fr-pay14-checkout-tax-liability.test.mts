// PAY-14 (payment audit 2026-12, found by a REAL Stripe test-mode run): Checkout Session creation was rejected by Stripe with
// "The automatic_tax[liability] value must be specified when on_behalf_of is set", so no checkout could start. The seller is the merchant of
// record (F-2419, Terms 6), so the tax liability is the connected account.
import { test } from "node:test";
import assert from "node:assert/strict";
const { buildCheckoutSessionParams } = await import("../../lib/checkout/take-rate");
const order = { id: "o1", tenantId: "t1", currency: "USD", subtotal: 10, discountAmount: 0, total: 10, items: [{ name: "Seed", price: 10, quantity: 1, productId: "p1" }] } as never;

test("automatic tax names the connected account as liable whenever on_behalf_of is used", () => {
  const { params } = buildCheckoutSessionParams({ order, connectAccountId: "acct_seller", origin: "https://x.test", fingerprint: "f" });
  assert.equal(params.payment_intent_data!.on_behalf_of, "acct_seller");
  assert.deepEqual(params.automatic_tax, { enabled: true, liability: { type: "account", account: "acct_seller" } });
});
