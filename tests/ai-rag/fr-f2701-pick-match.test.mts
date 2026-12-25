// F-2701: the dose tool never silently takes the first alphabetical match.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickByName } from "../../lib/ai/tools/pick-match";
const n = (s: string) => ({ name: s });
test("exact name wins, single match is used, several matches are reported", () => {
  const items = [n("Zinc 33"), n("Zinc 33 Plus Boron")];
  assert.deepEqual(pickByName(items, "zinc 33", (i) => i.name), { kind: "one", item: n("Zinc 33") });
  assert.deepEqual(pickByName(items, "Zinc", (i) => i.name), { kind: "ambiguous", names: ["Zinc 33", "Zinc 33 Plus Boron"] });
  assert.deepEqual(pickByName([n("Zinc 33 Plus Boron")], "zinc 33 plus", (i) => i.name), { kind: "one", item: n("Zinc 33 Plus Boron") });
  assert.deepEqual(pickByName([], "x", (i: { name: string }) => i.name), { kind: "none" });
  assert.equal((pickByName(Array.from({ length: 9 }, (_, i) => n("Z" + i)), "z", (i) => i.name) as { names: string[] }).names.length, 5);
});
test("the dose tool asks instead of guessing", () => {
  const d = readFileSync(new URL("../../lib/ai/tools/definitions.ts", import.meta.url), "utf8");
  assert.ok(d.includes("pickByName(data.configs") && d.includes("Ask the farmer which one they mean") && !d.includes("const cfg = data.configs[0]"));
});
test("F-2711: product search flags restricted-use products and tells the model to mention the licence", () => {
  const d = readFileSync(new URL("../../lib/ai/tools/definitions.ts", import.meta.url), "utf8");
  assert.ok(d.includes("restrictedUse: true") && d.includes("regulatoryClass: true") && d.includes("a licence is required"));
});
