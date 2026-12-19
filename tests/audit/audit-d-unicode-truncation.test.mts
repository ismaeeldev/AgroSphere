import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { safeSlice } from "../../lib/safe-slice";
import { singleLine } from "../../lib/support/shared";

// D-004: truncation must never leave a lone surrogate.
const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const s = "a".repeat(159) + "\u{1F33E}\u{1F33E}"; // emoji straddles index 160
assert.ok(lone.test(s.slice(0, 160)), "precondition: naive slice splits the pair");
assert.ok(!lone.test(safeSlice(s, 160)));
assert.equal(safeSlice("abc", 10), "abc");
assert.ok(!lone.test(singleLine("b".repeat(149) + "\u{1F33E}")), "singleLine must not split an emoji");
for (const f of ["app/(storefront)/products/[id]/page.tsx", "app/(storefront)/case-studies/[id]/page.tsx"]) {
  assert.ok(!/description\.slice\(0, |problem\.slice\(0, /.test(readFileSync(f, "utf8")), `${f}: use safeSlice`);
}
console.log("audit-d-unicode-truncation OK");
