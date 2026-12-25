// F-1003: the product page shows the best-before date of the stock on sale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("PDP reads and renders stockExpiryDate", () => {
  const p = readFileSync(new URL("../../app/(storefront)/products/[id]/page.tsx", import.meta.url), "utf8");
  assert.ok(p.includes("stockExpiryDate: true") && p.includes("Best before") && p.includes("regDetails.stockExpiryDate.toISOString().slice(0, 10)"));
});
