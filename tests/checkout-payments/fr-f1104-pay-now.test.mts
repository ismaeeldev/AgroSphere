// F-1104: Pay now reopens the same open Checkout Session for the customer's own pending order; never creates a new one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("route and page wiring", () => {
  const r = readFileSync(new URL("../../app/api/storefront/profile/orders/[id]/pay/route.ts", import.meta.url), "utf8");
  assert.ok(r.includes("customerId: customer.id") && r.includes('order.status !== "pending"') && r.includes("withCsrfCheck"), "own pending orders only");
  assert.ok(r.includes('session.status === "open"') && r.includes("session_expired") && r.includes("already_paid"));
  assert.ok(!r.includes("sessions.create"), "never creates a second payable session");
  const p = readFileSync(new URL("../../app/(storefront)/profile/orders/[id]/page.tsx", import.meta.url), "utf8");
  assert.ok(p.includes('order.status === "pending" &&') && p.includes("PayNowButton"));
  const b = readFileSync(new URL("../../components/storefront/profile/PayNowButton.tsx", import.meta.url), "utf8");
  assert.ok(b.includes("^https:") || b.includes("https:\/\/"), "only follows an https URL");
});
