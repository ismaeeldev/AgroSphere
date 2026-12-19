// F-2170 / F-2171 / F-2173: description line breaks render, the default guarantee copy makes no blanket claim, and wishlist images use the delivery helpers.
// The first two are source-level checks (the component is a large client component); F-2173 checks the helper the wishlist now calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deliveryImageUrl } from "../../lib/storefront/image-delivery";
import { safeImageUrl } from "../../lib/storefront/home-content";

const root = join(import.meta.dirname, "..", "..");

test("F-2170: product descriptions keep their line breaks", () => {
  const src = readFileSync(join(root, "app/(storefront)/products/[id]/ProductDetailsClient.tsx"), "utf8");
  assert.equal((src.match(/whitespace-pre-line[^"]*"[^>]*>\{product\.description\}/g) ?? []).length, 2);
});

test("F-2171: the default guarantee copy does not claim every product has a label page", () => {
  const src = readFileSync(join(root, "lib/storefront/home-content-defaults.ts"), "utf8");
  assert.ok(!src.includes("on every product page"));
});

test("F-2173: a Cloudinary wishlist image is served as a size-limited auto-format derivative", () => {
  const src = "https://res.cloudinary.com/demo/image/upload/v1700000000/agrosphere/t/products/x.jpg";
  const out = deliveryImageUrl(safeImageUrl(src), 160)!;
  assert.match(out, /f_auto,q_auto,c_limit,w_\d+/);
  assert.equal(safeImageUrl("javascript:alert(1)"), null, "unsafe URLs are dropped");
});
