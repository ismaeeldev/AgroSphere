// F-2178: catalog cards and cart lines use SafeImg (leaf placeholder on a failed image), not a bare <img>. Source-level check (both are client-heavy components).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "..");

for (const rel of ["components/storefront/catalog/ProductCard.tsx", "components/storefront/cart/CartItem.tsx"]) {
  test(`${rel} uses SafeImg and has no bare <img>`, () => {
    const src = readFileSync(join(root, rel), "utf8");
    assert.ok(src.includes("SafeImg"), "imports and renders SafeImg");
    assert.ok(!/<img\s/.test(src), "no bare <img> left");
  });
}
