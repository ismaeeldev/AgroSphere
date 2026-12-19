// F-1013: price per litre / kg from numeric pack size.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pricePerBaseUnit, packSizeError } from "../../lib/pack-unit-price";
test("unit price maths", () => {
  assert.deepEqual(pricePerBaseUnit(25, 5, "l"), { amount: 5, per: "litre" });
  assert.deepEqual(pricePerBaseUnit(4.5, 500, "ml"), { amount: 9, per: "litre" });
  assert.deepEqual(pricePerBaseUnit(30, 50, "kg"), { amount: 0.6, per: "kg" });
  assert.deepEqual(pricePerBaseUnit(3, 250, "g"), { amount: 12, per: "kg" });
  assert.equal(pricePerBaseUnit(3, 0, "g"), null);
  assert.equal(pricePerBaseUnit(3, 5, "oz"), null);
  assert.equal(pricePerBaseUnit(3, null, null), null);
});
test("size and unit go together", () => {
  assert.ok(packSizeError({ packSize: 5, packUnit: null }));
  assert.ok(packSizeError({ packSize: null, packUnit: "l" }));
  assert.equal(packSizeError({ packSize: 5, packUnit: "l" }), null);
  assert.equal(packSizeError({}), null);
});
test("validation schema accepts and normalises pack size", async () => {
  const { productBaseSchema } = await import("../../lib/product-validation");
  const shape = productBaseSchema.shape;
  assert.equal(shape.packSize.parse("2.5"), 2.5);
  assert.equal(shape.packSize.parse(""), null);
  assert.equal(shape.packUnit.parse("kg"), "kg");
  assert.equal(shape.packUnit.parse(""), null);
  assert.throws(() => shape.packUnit.parse("oz"));
  assert.throws(() => shape.packSize.parse("-1"));
});
