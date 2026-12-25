// F-1000/F-1300 (pure + static): expired stock is never sellable; the date is inclusive of its last day.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isStockExpired } from "../../lib/products/expiry";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
test("expiry boundary is the day after the date", () => {
  const now = new Date("2026-11-21T12:00:00Z");
  assert.equal(isStockExpired("2026-11-20", now), true);
  assert.equal(isStockExpired("2026-11-21", now), false);
  assert.equal(isStockExpired(new Date("2027-01-01"), now), false);
  assert.equal(isStockExpired(null, now), false);
  assert.equal(isStockExpired(undefined, now), false);
});
test("checkout, add-to-cart and the product API all know about expiry", () => {
  assert.ok(read("../../lib/checkout/cart.ts").includes("!isStockExpired(it.product.stockExpiryDate)"));
  assert.ok(read("../../lib/storefront/product-actions.ts").includes("isStockExpired(product.stockExpiryDate)"));
  assert.ok(read("../../lib/product-validation.ts").includes("stockExpiryDate"));
  assert.ok(read("../../app/api/dashboard/products/[id]/route.ts").includes("stockExpiryDate"));
  assert.ok(read("../../components/dashboard/products/ProductFormClient.tsx").includes("Best-before date"));
});
