// F-2419: the checkout PaymentIntent names the connected account as the merchant of record (on_behalf_of) and still pays it through transfer_data.
import { test } from "node:test";
import assert from "node:assert/strict";
const { buildCheckoutSessionParams } = await import("../../lib/checkout/take-rate");
const order = { id: "o1", tenantId: "t1", currency: "USD", subtotal: 10, discountAmount: 0, total: 10, items: [{ name: "Seed", price: 10, quantity: 1, productId: "p1" }] } as never;
test("on_behalf_of", () => {
  const r = buildCheckoutSessionParams({ order, connectAccountId: "acct_seller", origin: "https://x.test", fingerprint: "f" });
  const pi = r.params.payment_intent_data!;
  assert.equal(pi.on_behalf_of, "acct_seller");
  assert.equal(pi.transfer_data?.destination, "acct_seller");
});
