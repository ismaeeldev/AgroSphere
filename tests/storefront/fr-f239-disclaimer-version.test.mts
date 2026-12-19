// F-239: the disclaimer version changes with the wording and is written on every diagnosis row.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { disclaimerVersionOf, DIAGNOSIS_DISCLAIMER_TEXT, DIAGNOSIS_DISCLAIMER_VERSION } from "../../lib/diagnosis/config";
test("version is stable for the same text and changes with it", () => {
  assert.equal(disclaimerVersionOf(DIAGNOSIS_DISCLAIMER_TEXT), DIAGNOSIS_DISCLAIMER_VERSION);
  assert.notEqual(disclaimerVersionOf(DIAGNOSIS_DISCLAIMER_TEXT + "!"), DIAGNOSIS_DISCLAIMER_VERSION);
  assert.match(DIAGNOSIS_DISCLAIMER_VERSION, /^v1-[0-9a-f]{8}$/);
});
test("service writes it with the acknowledgement timestamp", () => {
  const s = readFileSync("lib/diagnosis/service.ts", "utf8");
  assert.match(s, /disclaimerAcknowledgedAt: now,\s+disclaimerVersion: DIAGNOSIS_DISCLAIMER_VERSION/);
});
