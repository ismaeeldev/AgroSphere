// F-2736: two close, different suggestions take the below-confidence (field officer) path.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isAmbiguousTop } from "../../lib/diagnosis/service";
const snap = (...s: [string, number][]) => ({ suggestions: s.map(([name, probability]) => ({ name, probability })) });
test("0.72 vs 0.70 is ambiguous", () => assert.equal(isAmbiguousTop(snap(["Early blight", 0.72], ["Septoria leaf spot", 0.7])), true));
test("clear leader is not", () => assert.equal(isAmbiguousTop(snap(["Early blight", 0.92], ["Septoria leaf spot", 0.5])), false));
test("single, healthy runner-up and same-name duplicates are not", () => {
  assert.equal(isAmbiguousTop(snap(["Early blight", 0.9])), false);
  assert.equal(isAmbiguousTop(snap(["Early blight", 0.8], ["Healthy", 0.75])), false);
  assert.equal(isAmbiguousTop(snap(["Early blight", 0.8], ["early blight", 0.78])), false);
  assert.equal(isAmbiguousTop(undefined), false);
});
