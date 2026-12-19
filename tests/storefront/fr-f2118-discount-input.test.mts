import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDiscountInput } from "../../lib/discounts/shared";

const base = { code: "spring25", type: "percentage", value: 10 };

test("F-2118: ASCII codes pass and are uppercased", () => {
  const r = parseDiscountInput(base);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.data.code, "SPRING25");
});

test("F-2118: look-alike Cyrillic letters are refused", () => {
  const r = parseDiscountInput({ ...base, code: "SPRINГ25" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.field, "code");
});

test("F-2120: minimum order value must have at most two decimals", () => {
  const bad = parseDiscountInput({ ...base, minimumOrderValue: 10.555 });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.field, "minimumOrderValue");
  assert.equal(parseDiscountInput({ ...base, minimumOrderValue: 10.5 }).ok, true);
});
