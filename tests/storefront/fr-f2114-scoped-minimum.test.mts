// F-2114: a product/category-scoped coupon's minimum is measured on the in-scope lines only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { eligibleSubtotal } from "../../lib/discounts/apply";

const lines = [
  { productId: "fung", categoryId: "c-fung", price: 1, quantity: 5 },
  { productId: "fert", categoryId: "c-fert", price: 1, quantity: 100 },
];
test("scoped minimum uses eligible lines only", () => {
  assert.equal(eligibleSubtotal({ scope: "categories", scopeIds: ["c-fung"] }, lines), 5);
  assert.equal(eligibleSubtotal({ scope: "products", scopeIds: ["fert"] }, lines), 100);
  assert.equal(eligibleSubtotal({ scope: "store_wide", scopeIds: [] }, lines), 105);
  assert.equal(eligibleSubtotal({ scope: "products", scopeIds: ["fung"] }, [{ ...lines[0], volumeUnitPrice: 0.5 }]), 2.5);
});
