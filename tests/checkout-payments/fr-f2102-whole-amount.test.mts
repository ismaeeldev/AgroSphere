// F-2102: a zero-decimal store (JPY, UGX ...) refuses fractional tier prices, bundle prices and fixed discounts,
// and allows them in a 2-decimal currency. Runs the real helper, and checks each route applies it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { wholeAmountCurrencyError } from "../../lib/product-validation";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("zero-decimal currency refuses fractional amounts", () => {
  assert.equal(wholeAmountCurrencyError(8.5, "JPY", "Tier price"), "Tier price in JPY must be a whole number (this currency has no decimals).");
  assert.equal(wholeAmountCurrencyError(12.5, "UGX", "Bundle price")?.includes("whole number"), true);
  assert.equal(wholeAmountCurrencyError(850, "JPY", "Tier price"), null);
});

test("two-decimal currency allows fractional amounts", () => {
  assert.equal(wholeAmountCurrencyError(8.5, "USD", "Tier price"), null);
  assert.equal(wholeAmountCurrencyError(99.99, "PKR", "Fixed discount"), null);
});

test("tier, bundle and fixed-discount routes apply the rule", () => {
  assert.ok(read("../../app/api/dashboard/products/[id]/price-breaks/route.ts").includes("wholeAmountCurrencyError("));
  assert.ok(read("../../app/api/dashboard/bundles/route.ts").includes("wholeAmountCurrencyError("));
  assert.ok(read("../../app/api/dashboard/bundles/[id]/route.ts").includes("wholeAmountCurrencyError("));
  assert.ok(read("../../app/api/dashboard/discounts/route.ts").includes("wholeAmountCurrencyError("));
  assert.ok(read("../../app/api/dashboard/discounts/[id]/route.ts").includes("wholeAmountCurrencyError("));
});
