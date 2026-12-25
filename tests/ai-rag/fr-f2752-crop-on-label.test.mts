// F-2752 / F-2733: a crop that is not on the product's label gets no dose; no recorded label crops = unchanged behaviour.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cropOnLabel, CROP_NOT_ON_LABEL_MESSAGE } from "../../lib/dosage/crop-fit";
test("matching", () => {
  assert.equal(cropOnLabel([], "Rice"), true, "no label data: unchanged");
  assert.equal(cropOnLabel(undefined, "Rice"), true);
  assert.equal(cropOnLabel(["Wheat"], "Rice"), false, "wheat-only product, rice chosen");
  assert.equal(cropOnLabel(["Wheat", "Barley"], "wheat"), true);
  assert.equal(cropOnLabel(["Winter wheat"], "Wheat"), true, "whole-word containment");
  assert.equal(cropOnLabel(["Wheat"], "Buckwheat"), false, "no partial-word match");
  assert.equal(cropOnLabel(["Maize (corn)"], "Maize"), true);
  assert.equal(cropOnLabel(["Wheat"], "  "), false);
  assert.match(CROP_NOT_ON_LABEL_MESSAGE("Rice", ["Wheat"]), /does not list Rice/);
});
test("the server plan refuses before computing", () => {
  const s = readFileSync(new URL("../../lib/dosage/storefront.ts", import.meta.url), "utf8");
  assert.ok(s.indexOf("crop_not_on_label") > 0 && s.indexOf("crop_not_on_label") < s.indexOf("return computeDosePlan({"));
});
