// F-412: a finance_manager's order view carries only the country of the delivery address.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { maskShippingAddressForFinance } from "../../lib/orders/mask-address";
test("mask", () => {
  assert.deepEqual(maskShippingAddressForFinance({ fullName: "Sam", phone: "+254", line1: "1 Rd", city: "T", country: "KE" }), { country: "KE" });
  assert.deepEqual(maskShippingAddressForFinance({ line1: "x" }), { country: "" });
  assert.equal(maskShippingAddressForFinance(null), null);
});
test("wired for finance-only viewers", () => {
  const r = readFileSync(new URL("../../app/api/dashboard/orders/[id]/route.ts", import.meta.url), "utf8");
  assert.ok(r.includes("financeOnly ? maskShippingAddressForFinance(order.shippingAddress) : order.shippingAddress"));
});
