// F-1013: a product can say what one unit is; validated, saved and shown on the product page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { productBaseSchema } = await import("../../lib/product-validation");
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
test("schema", () => {
  const f = productBaseSchema.shape.packLabel;
  assert.equal(f.parse(" 1 litre bottle "), "1 litre bottle");
  assert.equal(f.parse(""), null);
  assert.equal(f.parse(undefined), null);
  assert.throws(() => f.parse("x".repeat(61)));
});
test("saved, editable, shown", () => {
  assert.ok(read("../../lib/product-create.ts").includes("packLabel: input.packLabel"));
  assert.ok(read("../../app/api/dashboard/products/[id]/route.ts").includes("packLabel: input.packLabel"));
  assert.ok(read("../../components/dashboard/products/ProductFormClient.tsx").includes("What one unit is"));
  assert.ok(read("../../app/(storefront)/products/[id]/page.tsx").includes("One unit is"));
});
