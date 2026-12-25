// F-1078: the product buy box says the price excludes tax and delivery.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("note", () => {
  const s = readFileSync(new URL("../../app/(storefront)/products/[id]/ProductDetailsClient.tsx", import.meta.url), "utf8");
  assert.ok(s.includes('data-testid="pdp-price-note"') && s.includes("Price excludes tax and delivery"));
  assert.ok(s.indexOf("pdp-price-note") > s.indexOf("pdp-price\"") && s.indexOf("pdp-price-note") < s.indexOf("pdp-stock"), "sits between the price and the stock line");
});
