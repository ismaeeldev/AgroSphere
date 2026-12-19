// F-2122: the mini-cart total adds bundle lines (bundle 100 + product 20 = 120), matching the /cart page total.
import { test } from "node:test";
import assert from "node:assert/strict";
import { miniCartSubtotalLabel } from "../../lib/cart/mini-cart-totals";
import { formatPrice } from "../../lib/storefront/home-catalog";

test("bundle 100 + product 20 shows 120.00 in the drawer", () => {
  assert.equal(miniCartSubtotalLabel(20, "USD", [{ unitPrice: 100, quantity: 1 }]), formatPrice("120.00", "USD"));
  assert.equal(miniCartSubtotalLabel(20, "USD", [{ unitPrice: 100, quantity: 2 }]), formatPrice("220.00", "USD"));
  assert.equal(miniCartSubtotalLabel(20, "USD", []), formatPrice("20.00", "USD"));
});

test("cent-exact (no float drift)", () => {
  assert.equal(miniCartSubtotalLabel(0.1, "USD", [{ unitPrice: 0.2, quantity: 1 }]), formatPrice("0.30", "USD"));
});
