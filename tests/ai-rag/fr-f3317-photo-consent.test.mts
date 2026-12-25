// F-3317: the capture-time disclaimer names the outside processor, and the stored version changes with the wording.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DIAGNOSIS_DISCLAIMER_TEXT, DIAGNOSIS_DISCLAIMER_VERSION, disclaimerVersionOf } from "../../lib/diagnosis/config";
test("disclaimer names the vendor and the version matches the text", () => {
  assert.match(DIAGNOSIS_DISCLAIMER_TEXT, /Kindwise/);
  assert.match(DIAGNOSIS_DISCLAIMER_TEXT, /photo is sent/);
  assert.equal(DIAGNOSIS_DISCLAIMER_VERSION, disclaimerVersionOf(DIAGNOSIS_DISCLAIMER_TEXT));
});
