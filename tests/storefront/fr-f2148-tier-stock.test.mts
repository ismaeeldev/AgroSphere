// F-2148: a volume tier that needs more units than the stock holds is not shown or nudged to.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextTierNudge, tiersReachableWithStock } from "../../lib/pricing/volume-pricing";

const tiers = [{ minQty: 10, price: 9 }, { minQty: 50, price: 8 }];

test("tiers above the stock are dropped", () => {
  assert.deepEqual(tiersReachableWithStock(tiers, 20).map((t) => t.minQty), [10]);
  assert.equal(tiersReachableWithStock(tiers, 5).length, 0);
  assert.equal(tiersReachableWithStock(tiers, 100).length, 2);
});

test("the nudge would ask for 3 more at 47 with stock 20: the component refuses it because 50 > 20", () => {
  const n = nextTierNudge(tiers, 47);
  assert.ok(n && n.minQty === 50);
  assert.ok(n.minQty > 20, "a tier above stock must not be nudged to");
});
