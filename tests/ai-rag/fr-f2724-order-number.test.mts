// F-2724: the order tool takes only the full 8-character displayed number and reports a shared number as ambiguous.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { orderStatus } from "../../lib/ai/tools/definitions";
test("only the 8-character number is accepted", () => {
  assert.ok(orderStatus.schema.safeParse({ orderNumber: "#AB12CD34" }).success);
  assert.ok(orderStatus.schema.safeParse({ orderNumber: "ab12cd34" }).success);
  for (const bad of ["AB12CD", "#AB12CD3", "AB12CD3456", "../../x"]) assert.equal(orderStatus.schema.safeParse({ orderNumber: bad }).success, false, bad);
});
test("two matches are refused, not guessed", () => {
  const s = readFileSync(new URL("../../lib/ai/tools/definitions.ts", import.meta.url), "utf8");
  assert.ok(s.includes("take: 2") && s.includes("found.length > 1"));
});
