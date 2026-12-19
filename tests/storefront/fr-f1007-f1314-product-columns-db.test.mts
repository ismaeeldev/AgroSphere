// F-1013 / F-1007 / F-1314: pack size, unit and target crops persist; the database refuses a size without a unit and more than 20 crops.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
test("schema normalises crops", async () => {
  const { productBaseSchema } = await import("../../lib/product-validation");
  const s = productBaseSchema.shape.targetCrops;
  assert.deepEqual(s.parse(["Rice", " rice ", "Maize"]), ["Rice", "Maize"]);
  assert.deepEqual(s.parse(undefined), []);
  assert.throws(() => s.parse(Array.from({ length: 21 }, (_, i) => `c${i}`)));
});
test("DB constraints", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const run = Date.now().toString(36);
  const t = await createTenant(`f1013-${run}`, "standard", `F1013 ${run}`);
  try {
    const cat = await withTenantContext(t, (tx) => tx.category.create({ data: { tenantId: t, name: "C" }, select: { id: true } }));
    const base = { tenantId: t, categoryId: cat.id, name: "P", description: "x ".repeat(30), price: 10, stock: 5, images: [] as string[] };
    const ok = await withTenantContext(t, (tx) => tx.product.create({ data: { ...base, packSize: 5, packUnit: "l", targetCrops: ["Rice", "Maize"] } as never, select: { id: true, packSize: true, targetCrops: true } }).catch((e: Error) => e));
    if (ok instanceof Error) throw ok;
    assert.equal(Number((ok as { packSize: unknown }).packSize), 5);
    assert.deepEqual((ok as { targetCrops: string[] }).targetCrops, ["Rice", "Maize"]);
    const bad = await withTenantContext(t, (tx) => tx.product.create({ data: { ...base, packSize: 5 } as never })).then(() => null, (e: Error) => e);
    assert.ok(bad, "size without unit must be refused by the CHECK");
    const many = await withTenantContext(t, (tx) => tx.product.create({ data: { ...base, targetCrops: Array.from({ length: 21 }, (_, i) => `c${i}`) } as never })).then(() => null, (e: Error) => e);
    assert.ok(many, "21 crops must be refused by the CHECK");
  } finally {
    await purgeTenant(t).catch(() => 0);
  }
});
