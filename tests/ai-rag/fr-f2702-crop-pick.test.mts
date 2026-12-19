// F-2702: "rice" with Basmati and Coarse crops must ask, never pick the first alphabetical one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickByName } from "../../lib/ai/tools/pick-match";
const crops = ["Popcorn", "Rice (Basmati)", "Rice (Coarse)", "Wheat"].map((name) => ({ name }));
const cand = (w: string) => crops.filter((c) => c.name.toLowerCase().includes(w.toLowerCase()));
test("crop word matching two crops is ambiguous and lists only those two", () => {
  assert.deepEqual(pickByName(cand("rice"), "rice", (c) => c.name), { kind: "ambiguous", names: ["Rice (Basmati)", "Rice (Coarse)"] });
});
test("exact crop name resolves; unknown crop is none", () => {
  assert.equal(pickByName(cand("wheat"), "wheat", (c) => c.name).kind, "one");
  assert.equal(pickByName(cand("corn"), "corn", (c) => c.name).kind, "one"); // only Popcorn contains it, but dose tool then still uses it: single candidate
  assert.equal(pickByName(cand("barley"), "barley", (c) => c.name).kind, "none");
});
test("dose tool filters crop candidates before picking", () => {
  const d = readFileSync(new URL("../../lib/ai/tools/definitions.ts", import.meta.url), "utf8");
  assert.ok(d.includes("cropCandidates") && d.includes("pickByName(cropCandidates"));
});
