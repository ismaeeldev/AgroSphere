import assert from "node:assert/strict";
import { productBaseSchema } from "../../lib/product-validation";

// D-006: digit-string stock/threshold (form posts, CSV import) must parse; the regex had lost its backslashes (/^s*d+s*$/) so every string was NaN.
const shape = productBaseSchema.shape;
const ok = shape.stock.safeParse("25");
assert.ok(ok.success && ok.data === 25, "string '25' must parse to 25");
assert.ok(shape.stock.safeParse(" 7 ").success, "padded digits");
assert.ok(!shape.stock.safeParse("1e3").success && !shape.stock.safeParse("-1").success && !shape.stock.safeParse("").success && !shape.stock.safeParse("abc").success);
assert.ok(shape.stock.safeParse(12).success);
console.log("audit-d-product-validation-digits OK");
