// F-209: an unpaid order shows "Calculated at payment" for tax instead of 0.00.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("label", () => {
  const p = readFileSync(new URL("../../app/(storefront)/profile/orders/[id]/page.tsx", import.meta.url), "utf8");
  assert.ok(p.includes('order.status === "pending" || order.status === "payment_failed" ? "Calculated at payment"'));
});
