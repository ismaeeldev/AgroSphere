// F-221: both confirmation paths pass the order page URL, so the email links to the invoice instead of promising it "soon".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("webhook and free-order confirmation pass orderUrl", () => {
  for (const f of ["../../lib/stripe/handlers/payment-confirmation.ts", "../../lib/checkout/stripe-session.ts"]) assert.ok(readFileSync(new URL(f, import.meta.url), "utf8").includes("orderUrl: customerOrderUrl("), f);
});
