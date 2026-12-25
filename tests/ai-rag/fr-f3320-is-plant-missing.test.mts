// F-3320: a vendor response without is_plant is "not confirmed as a plant", never a plant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeKindwiseResponse } from "../../lib/diagnosis/kindwise";
test("missing is_plant is not a plant; explicit true/probability still works", () => {
  assert.equal(normalizeKindwiseResponse({ result: { disease: { suggestions: [] } } }).isPlant, false);
  assert.equal(normalizeKindwiseResponse({ result: { is_plant: { binary: true }, disease: { suggestions: [] } } }).isPlant, true);
  assert.equal(normalizeKindwiseResponse({ result: { is_plant: { probability: 0.9 }, disease: { suggestions: [] } } }).isPlant, true);
  assert.equal(normalizeKindwiseResponse({ result: { is_plant: { probability: 0.2 }, disease: { suggestions: [] } } }).isPlant, false);
});
