// F-2101: fractional list prices are refused in zero-decimal currencies (create, edit and CSV import), allowed in 2-decimal ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { priceCurrencyError } from "../../lib/product-validation";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
test("rule", () => {
  assert.equal(priceCurrencyError({ price: 1500.5, currency: "UGX" }), "Prices in UGX are whole numbers (this currency has no decimals).");
  assert.equal(priceCurrencyError({ price: 99.99, currency: "JPY" })?.includes("whole numbers"), true);
  assert.equal(priceCurrencyError({ price: 1500, currency: "UGX" }), null);
  assert.equal(priceCurrencyError({ price: 1500.5, currency: "USD" }), null);
});
test("create, edit and import all apply it", () => {
  for (const f of ["../../app/api/dashboard/products/route.ts", "../../app/api/dashboard/products/[id]/route.ts", "../../lib/product-import/row-validate.ts"]) assert.ok(read(f).includes("priceCurrencyError("), f);
});
