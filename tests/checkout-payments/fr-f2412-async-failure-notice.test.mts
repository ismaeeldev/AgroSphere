// F-2412: a delayed-payment failure queues the customer's status notification after commit. Source-level check of the handler wiring (the webhook
// needs a Stripe event and a database, covered by the existing payment webhook tests).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "..");

test("async payment failure enqueues the payment_failed customer notice after the transaction", () => {
  const src = readFileSync(join(root, "lib/stripe/handlers/async-payment.ts"), "utf8");
  assert.match(src, /enqueueOrderStatusNotification\(\{ orderId, tenantId: facts\.tenantId, status: "payment_failed" \}\)/);
  const afterTx = src.indexOf("if (note === \"payment_failed\")");
  assert.ok(afterTx > src.indexOf("withTenantContext(facts.tenantId"), "queued after the transaction, not inside it");
});
