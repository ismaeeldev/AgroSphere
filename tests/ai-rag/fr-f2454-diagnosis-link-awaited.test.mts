// F-2454: the diagnosis-to-order link is awaited inside checkout (a serverless instance cannot freeze before it lands), and still never fails checkout.
// Source-level check of the call site (the checkout path needs Stripe).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "..");

test("the resultingOrderId link is awaited and its failure is caught, not thrown", () => {
  const src = readFileSync(join(root, "lib/checkout/stripe-session.ts"), "utf8");
  assert.ok(!src.includes("void withTenantContext(tenantId, (tx) => linkDiagnosisToOrder"), "not fire-and-forget");
  assert.match(src, /await withTenantContext\(tenantId, \(tx\) => linkDiagnosisToOrder\(tx,[\s\S]*?\)\.catch\(/);
});
