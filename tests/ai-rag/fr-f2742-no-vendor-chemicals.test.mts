// F-2742: the above-floor diagnosis response never carries the vendor's chemical names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("service strips vendor chemical advice from the response", () => {
  const s = readFileSync(new URL("../../lib/diagnosis/service.ts", import.meta.url), "utf8");
  assert.ok(s.includes("treatment: { ...result.treatment, chemical: [] }"));
  assert.ok(!/treatment: result\.treatment,/.test(s));
});
