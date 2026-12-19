// F-2440 / F-2441: a cancelled or refunded order is never described as received, and a cancelled order says it is refunded only if it was charged.
// Source-level checks (the success component is client-side; the timeline copy is a plain table).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "..");

test("F-2440: cancelled and refunded map to a closed phase, not 'We've received your order'", () => {
  const src = readFileSync(join(root, "components/storefront/checkout/CheckoutSuccessStatus.tsx"), "utf8");
  assert.match(src, /case "cancelled":\s*case "refunded":\s*return "closed"/);
  assert.ok(!src.includes('"cancelled":\n    case "refunded":\n    case "disputed"'));
  assert.ok(src.includes("This order is closed"));
});

test("F-2441: the cancelled hint refunds only when the customer was charged", () => {
  const src = readFileSync(join(root, "lib/profile/order-timeline.ts"), "utf8");
  assert.ok(src.includes("If you were charged, the payment is refunded to your card."));
  assert.ok(!src.includes("Any payment is refunded to your card."));
});
