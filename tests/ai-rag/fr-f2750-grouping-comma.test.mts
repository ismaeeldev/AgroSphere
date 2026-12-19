// F-2750: "1,500" must be refused, never read as 1.5; "2,5" stays 2.5.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDecimal, rat } from "../../lib/dosage/exact";
import { parseArea } from "../../lib/dosage/plan";
test("grouping comma refused, decimal comma kept", () => {
  assert.equal(parseDecimal("1,500"), null);
  assert.equal(parseDecimal("2,500"), null);
  assert.equal(parseDecimal("1,2,3"), null);
  assert.deepEqual(parseDecimal("2,5"), rat(5, 2));
  assert.deepEqual(parseDecimal("2,25"), rat(9, 4));
  assert.deepEqual(parseDecimal("1500"), rat(1500, 1));
});
test("area 1,500 acre is refused with a rewrite hint", () => {
  const r = parseArea("1,500", "acre");
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.message, /1500/);
});
