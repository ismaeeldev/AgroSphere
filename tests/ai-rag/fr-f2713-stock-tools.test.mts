// F-2713: the chat stock tools use the product/tenant low-stock rule and give a coarse unit count.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isLowStock } from "../../lib/low-stock";
test("threshold 50, stock 20 is low (same rule the product page uses)", () => {
  assert.equal(isLowStock(20, 50, 5), true);
  assert.equal(isLowStock(20, null, 5), false);
});
test("tools read the threshold and band the count", () => {
  const s = readFileSync(new URL("../../lib/ai/tools/definitions.ts", import.meta.url), "utf8");
  assert.ok(s.includes("lowStockThreshold: true") && s.includes("stockLabel(found.stock, found.lowStockThreshold, lowDefault)") && s.includes("STOCK_COUNT_BAND"));
  assert.ok(!s.includes("Math.min(found.stock, 100)"));
});
