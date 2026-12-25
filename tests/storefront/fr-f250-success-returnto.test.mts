// F-250: the order confirmation page keeps the order id (validated, URL-encoded) in returnTo when the session expired.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("returnTo keeps the order id", () => {
  const p = readFileSync(new URL("../../app/(storefront)/checkout/success/page.tsx", import.meta.url), "utf8");
  assert.ok(p.includes("`/checkout/success?orderId=${orderId}`") && p.includes("encodeURIComponent(returnTo)") && p.includes("ORDER_ID_PATTERN.test(raw)"));
});
