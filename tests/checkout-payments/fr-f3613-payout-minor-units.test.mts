// F-3613: payout amounts convert from Stripe minor units with the currency's own exponent (JPY is whole units, USD has cents).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fromMinorUnits } from "../../lib/checkout/take-rate";

test("the conversion uses the currency exponent", () => {
  assert.equal(fromMinorUnits(50000, "JPY"), 50000);
  assert.equal(fromMinorUnits(12345, "USD"), 123.45);
  assert.equal(fromMinorUnits(50000, "UGX"), 50000);
});

test("getPayouts no longer divides every payout by 100", () => {
  const s = readFileSync(new URL("../../lib/finance/queries.ts", import.meta.url), "utf8");
  assert.ok(s.includes("amount: fromMinorUnits(p.amount, p.currency)"));
  assert.ok(!s.includes("p.amount / 100"));
});
