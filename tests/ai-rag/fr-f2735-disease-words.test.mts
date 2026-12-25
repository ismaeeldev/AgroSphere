// F-2735: disease keywords match whole words, so a plant or pest name does not pick the wrong class.
import { test } from "node:test";
import assert from "node:assert/strict";
import { categorizeKindwiseDisease as cat } from "../../lib/diagnosis/categories";

test("a pest name that contains a keyword as part of a word is not mis-classified", () => {
  assert.equal(cat("Termite damage"), "pest_insect");
  assert.equal(cat("Tumbleweed"), "unknown");
  assert.equal(cat("Carrot"), "unknown");
});

test("citrus greening described as yellowing is not a viral mosaic by that word alone", () => {
  assert.notEqual(cat("Citrus greening", "yellowing"), "viral_mosaic");
  assert.equal(cat("Tomato mosaic virus"), "viral_mosaic");
});

test("common disease and pest names still map correctly, including plurals and compounds", () => {
  assert.equal(cat("Black rot"), "fungal_mildew");
  assert.equal(cat("Powdery mildew"), "fungal_mildew");
  assert.equal(cat("Spider mites"), "pest_mite");
  assert.equal(cat("Armyworm"), "pest_insect");
  assert.equal(cat("Leafhopper"), "pest_insect");
  assert.equal(cat("Wheat leaf rust"), "fungal_rust");
  assert.equal(cat("Root-rot"), "fungal_mildew");
});
