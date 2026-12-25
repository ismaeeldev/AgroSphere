// F-2752: the storefront calculator carries each product's label crops and offers only products that fit the chosen crop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { toConfigDTO } from "../../lib/dosage/queries";
import { cropOnLabel } from "../../lib/dosage/crop-fit";

const row = (name: string, targetCrops: string[] | undefined) =>
  ({
    id: `cfg-${name}`,
    productId: `p-${name}`,
    baseDoseValue: { toNumber: () => 2 },
    baseDoseUnit: "ml_per_litre",
    description: "",
    product: { id: `p-${name}`, name, images: [], targetCrops },
  }) as unknown as Parameters<typeof toConfigDTO>[0];

test("the DTO carries the label crops (empty when none recorded)", () => {
  assert.deepEqual(toConfigDTO(row("Wheatkill", ["Wheat"])).labelCrops, ["Wheat"]);
  assert.deepEqual(toConfigDTO(row("Generic", undefined)).labelCrops, []);
});

test("choosing rice offers no wheat-only product; a crop-free product stays available", () => {
  const products = [toConfigDTO(row("Wheatkill", ["Wheat"])), toConfigDTO(row("Generic", undefined))];
  const offered = products.filter((p) => cropOnLabel(p.labelCrops, "Rice")).map((p) => p.productName);
  assert.deepEqual(offered, ["Generic"]);
});

test("the calculator renders only the crop-fitting list", () => {
  const s = readFileSync(new URL("../../app/(storefront)/precision-dose/PrecisionDoseClient.tsx", import.meta.url), "utf8");
  assert.ok(s.includes("cropOnLabel(p.labelCrops, crop.name)"));
  assert.ok(s.includes("{cropProducts.map((p) => {"));
});
