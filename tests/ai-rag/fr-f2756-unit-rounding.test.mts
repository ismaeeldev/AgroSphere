// F-2756: 999.6 mL must read as litres, never "1000 mL".
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatQty, rat, qtyText } from "../../lib/dosage/exact";
test("999.6 mL is shown in litres", () => {
  const q = formatQty(rat(9996, 10), "milliliters", "metric");
  assert.equal(q.unit, "L");
  assert.ok(!qtyText(q).includes("1000"));
  const g = formatQty(rat(9996, 10), "grams", "metric");
  assert.equal(g.unit, "kg");
});
test("999.4 mL stays in mL and 500 mL unchanged", () => {
  assert.equal(formatQty(rat(9994, 10), "milliliters", "metric").unit, "mL");
  assert.equal(qtyText(formatQty(rat(500), "milliliters", "metric")), "500 mL");
});
