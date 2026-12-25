// F-818: production must declare its own AUDIT_CHAIN_SECRET (not borrow AUTH_SECRET); the doc lists it for rotation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ENV_SPEC } from "../../lib/deploy/env-spec";
test("env spec", () => {
  const s = ENV_SPEC.find((x) => x.name === "AUDIT_CHAIN_SECRET")!;
  assert.equal(s.need.production, "required");
  assert.ok(!s.need.staging && !s.need.local, "only production is forced");
  assert.ok(readFileSync(new URL("../../../docs/SECURITY-OPERATIONS.md", import.meta.url), "utf8").includes("AUDIT_CHAIN_SECRET"));
});
