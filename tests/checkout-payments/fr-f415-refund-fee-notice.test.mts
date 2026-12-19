// F-415: both refund surfaces tell the tenant that Stripe keeps its fee.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("fee notice present", () => {
  for (const f of ["../../components/dashboard/orders/RefundDialog.tsx", "../../components/dashboard/orders/OrderDetailClient.tsx"]) assert.ok(readFileSync(new URL(f, import.meta.url), "utf8").includes("FEE_COPY.refundRule"), f);
});
