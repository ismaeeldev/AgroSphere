// F-213: no shipping address in the confirmation mail when the account email is unverified.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOrderConfirmationHtml } from "../../lib/notifications/order-confirmation";
const base = { orderId: "ord_abcdef123456", customerEmail: "v@x.com", customerName: "Vic", tenantName: "Shop", oversold: false, currency: "USD", items: [{ name: "Seed", price: 5, quantity: 1 }], subtotal: 5, discountAmount: 0, total: 5, shippingAddress: { line1: "12 Secret Lane", city: "Hidden" } };
test("address withheld when unverified, shown otherwise", () => {
  const un = buildOrderConfirmationHtml({ ...base, emailVerified: false });
  assert.ok(!un.includes("Secret Lane") && un.includes("not been verified"));
  assert.ok(buildOrderConfirmationHtml({ ...base, emailVerified: true }).includes("Secret Lane"));
  assert.ok(buildOrderConfirmationHtml(base).includes("Secret Lane"));
});
