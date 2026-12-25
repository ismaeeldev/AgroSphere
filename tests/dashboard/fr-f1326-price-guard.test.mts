import { test } from "node:test";
import assert from "node:assert/strict";
import { isLargePriceChange } from "../../lib/product-price-guard";

test("F-1326 150 -> 1500 needs confirming, small edits do not", () => {
  assert.equal(isLargePriceChange(150, 1500), true);
  assert.equal(isLargePriceChange(150, 15), true);
  assert.equal(isLargePriceChange(150, 160), false);
  assert.equal(isLargePriceChange(100, 150), false); // exactly +50% is allowed
  assert.equal(isLargePriceChange(100, 150.01), true);
  assert.equal(isLargePriceChange(0, 50), false);
});
