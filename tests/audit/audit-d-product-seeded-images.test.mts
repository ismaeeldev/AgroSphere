import assert from "node:assert/strict";
import { productBaseSchema, foreignAssetError } from "../../lib/product-validation";

// D-007: seeded (default catalog / demo) products carry "/images/products/x.png". Editing them must not fail with "URLs must be valid https links".
const img = productBaseSchema.shape.images;
assert.ok(img.safeParse(["/images/products/bioGrow.png"]).success, "bundled relative image accepted");
assert.ok(img.safeParse(["https://res.cloudinary.com/x/image/upload/v1/a.png"]).success);
for (const bad of ["javascript:alert(1)", "//evil.com/x.png", "/images/../secret.png", "/other/x.png", "http://x/y.png", "/images/a b.png", "data:image/png;base64,AAA"]) {
  assert.ok(!img.safeParse([bad]).success, `rejected: ${bad}`);
}
// a NEW relative value is still refused by the tenant-asset gate; an unchanged legacy one is kept.
assert.ok(foreignAssetError("t1", ["/images/products/new.png"], []) !== null);
assert.equal(foreignAssetError("t1", ["/images/products/old.png"], ["/images/products/old.png"]), null);
console.log("audit-d-product-seeded-images OK");
