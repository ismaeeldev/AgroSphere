// F-1045: a farm address can carry a village / landmark / directions line: validated, kept, and printed on the invoice, slip, emails and order pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseShippingAddress } from "../../lib/checkout/shared";
import { shippingAddressLines } from "../../lib/orders/invoice-pdf";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const base = { fullName: "Sam", phone: "+254700000000", line1: "Kamau farm", city: "Nakuru", country: "KE" };
test("landmark is optional, trimmed and length-limited", () => {
  const ok = parseShippingAddress({ ...base, landmark: "  Behind the red church, 2 km past the river  " });
  assert.ok(ok.ok && ok.data.landmark === "Behind the red church, 2 km past the river");
  assert.ok(parseShippingAddress(base).ok);
  assert.equal(parseShippingAddress({ ...base, landmark: "x".repeat(201) }).ok, false);
  assert.equal(parseShippingAddress({ ...base, landmark: "a\u0000b" }).ok, false);
});
test("address lines include it before the city", () => {
  const l = shippingAddressLines({ ...base, landmark: "Near the dam", region: "Rift" });
  assert.deepEqual(l.slice(0, 4), ["Sam", "Kamau farm", "Near the dam", "Nakuru, Rift"]);
});
test("shown at checkout, in the confirmation email and on order pages", () => {
  assert.ok(read("../../components/storefront/checkout/CheckoutView.tsx").includes('name: "landmark"'));
  assert.ok(read("../../lib/notifications/order-confirmation.ts").includes('s("landmark")'));
  assert.ok(read("../../app/(storefront)/profile/orders/[id]/page.tsx").includes('"landmark"'));
  assert.ok(read("../../components/dashboard/orders/OrderDetailClient.tsx").includes("address.landmark"));
});
