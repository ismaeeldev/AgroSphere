// F-1080: the product page tells the buyer how long they have to ask for a return.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { returnWindowSummary } from "../../lib/store-policies/shared";
test("summary", () => {
  assert.equal(returnWindowSummary({ returnWindowDays: null, returnsPolicy: null }), null, "no policy, no promise");
  assert.equal(returnWindowSummary({ returnWindowDays: 0, returnsPolicy: "x" }), null, "0 = no online returns");
  assert.match(returnWindowSummary({ returnWindowDays: 7, returnsPolicy: null })!, /within 7 days of delivery/);
  assert.match(returnWindowSummary({ returnWindowDays: 1, returnsPolicy: null })!, /within 1 day of delivery/);
  assert.match(returnWindowSummary({ returnWindowDays: null, returnsPolicy: "Opened chemicals are not returnable." })!, /within 14 days/);
});
test("wired", () => {
  assert.ok(readFileSync(new URL("../../app/(storefront)/products/[id]/page.tsx", import.meta.url), "utf8").includes("returnNote={returnWindowSummary(policies)}"));
  assert.ok(readFileSync(new URL("../../app/(storefront)/products/[id]/ProductDetailsClient.tsx", import.meta.url), "utf8").includes('data-testid="return-window-note"'));
});
