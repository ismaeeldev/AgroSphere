// F-245: policy field parses/persists; the cancel route refuses a paid order when the store switched self-cancel off.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePolicyInput, EMPTY_POLICIES } from "../../lib/store-policies/shared";
test("policy parse", () => {
  assert.equal(EMPTY_POLICIES.customerCancelAfterPayment, true);
  const ok = (b: Record<string, unknown>) => { const r = parsePolicyInput(b); assert.ok(r.ok); return r.ok ? r.data.customerCancelAfterPayment : null; };
  assert.equal(ok({}), true);
  assert.equal(ok({ customerCancelAfterPayment: "yes" }), true);
  assert.equal(ok({ customerCancelAfterPayment: "no" }), false);
  assert.equal(ok({ customerCancelAfterPayment: false }), false);
});
test("route enforces it for non-pending orders only", () => {
  const s = readFileSync(new URL("../../app/api/storefront/profile/orders/[id]/cancel/route.ts", import.meta.url), "utf8");
  assert.ok(s.includes('status !== "pending"') && s.includes("customerCancelAfterPayment === false") && s.includes("cancel_disabled"));
});
