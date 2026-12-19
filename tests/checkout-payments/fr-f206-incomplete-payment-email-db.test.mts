// F-206: customer is told an expired/declined checkout was not charged and the cart is saved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCheckoutIncompleteEmail } from "../../lib/notifications/checkout-incomplete";
test("copy", () => {
  const { subject, html } = buildCheckoutIncompleteEmail({ orderId: "ord_abcdef123456", customerEmail: "a@b.c", customerName: "<b>Jo</b>", tenantName: "Shop", cartUrl: "https://shop.example.com/cart" });
  assert.ok(subject.includes("did not complete"));
  assert.ok(html.includes("not been charged") && html.includes("cart is still saved") && html.includes("https://shop.example.com/cart"));
  assert.ok(!html.includes("<b>Jo</b>"));
});
