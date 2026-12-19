// F-261: the minimum-order message states the rule (after discounts, before tax).
import { test } from "node:test";
import assert from "node:assert/strict";
import { minimumOrderMessage } from "../../lib/store-policies/shared";
test("copy", () => {
  const m = minimumOrderMessage(50, 12.5, (n) => `$${n.toFixed(2)}`);
  assert.ok(m.includes("counted after discounts and before tax") && m.includes("$50.00") && m.includes("$12.50"));
});
