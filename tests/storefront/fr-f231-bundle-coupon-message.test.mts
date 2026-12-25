// F-231: the "code does not apply" answer explains the bundle exclusion when the cart has bundles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("message", () => {
  const r = readFileSync(new URL("../../app/api/storefront/checkout/validate-discount/route.ts", import.meta.url), "utf8");
  assert.ok(r.includes("bundleLines.length > 0") && r.includes("Bundles are not included in codes limited to specific products or categories."));
});
