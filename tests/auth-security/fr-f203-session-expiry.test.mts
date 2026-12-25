// F-203: Checkout Sessions get an explicit short expires_at (>= Stripe's 30 min minimum), deterministic when supplied.
import { test } from "node:test";
import assert from "node:assert/strict";
const { buildCheckoutSessionParams, CHECKOUT_SESSION_TTL_MS } = await import("../../lib/checkout/take-rate");
const order = { id: "o1", tenantId: "t1", currency: "USD", subtotal: 10, discountAmount: 0, total: 10, items: [{ name: "Seed", price: 10, quantity: 1, productId: "p1" }] } as never;
test("expires_at", () => {
  assert.ok(CHECKOUT_SESSION_TTL_MS >= 30 * 60_000 && CHECKOUT_SESSION_TTL_MS <= 2 * 3600_000);
  const now = Math.floor(Date.now() / 1000);
  const d = buildCheckoutSessionParams({ order, connectAccountId: "acct_x", origin: "https://x.test", fingerprint: "f" });
  const e = d.params.expires_at!;
  assert.ok(e >= now + 30 * 60 && e <= now + 2 * 3600);
  const fixed = buildCheckoutSessionParams({ order, connectAccountId: "acct_x", origin: "https://x.test", fingerprint: "f", expiresAtUnix: 1234567890 });
  assert.equal(fixed.params.expires_at, 1234567890);
});
