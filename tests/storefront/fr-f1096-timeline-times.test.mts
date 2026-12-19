import { test } from "node:test";
import assert from "node:assert/strict";
import { buildOrderTimeline } from "../../lib/profile/order-timeline";

test("F-1096 each reached status carries its own time (packing = 'Being prepared')", () => {
  const steps = buildOrderTimeline("shipped", "2026-01-01T09:00:00Z", [
    { to: "payment_confirmed", at: "2026-01-01T09:05:00Z" },
    { to: "processing", at: "2026-01-02T10:30:00Z" },
    { to: "shipped", at: "2026-01-03T08:00:00Z" },
  ]);
  const by = Object.fromEntries(steps.map((s) => [s.key, s.at]));
  assert.equal(by.paid, "2026-01-01T09:05:00Z");
  assert.equal(by.processing, "2026-01-02T10:30:00Z");
  assert.equal(by.shipped, "2026-01-03T08:00:00Z");
  assert.equal(by.delivered, null);
});
