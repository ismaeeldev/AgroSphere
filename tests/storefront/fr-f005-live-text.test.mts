// F-005/F-632: admin confirmations state the propagation window.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("publish confirmations say within a minute", () => {
  assert.match(readFileSync("components/platform/settings/LegalClient.tsx", "utf8"), /within a minute/);
  assert.match(readFileSync("components/platform/billing/FeatureMatrixClient.tsx", "utf8"), /within a minute/);
});
