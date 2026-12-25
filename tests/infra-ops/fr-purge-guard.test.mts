// Test-helper safety: purgeTenant must refuse a non-string/odd id instead of running a tenant-wide delete.
import { test } from "node:test";
import assert from "node:assert/strict";
import { purgeTenant } from "../helpers/r12i.mts";
test("refuses bad ids", async () => {
  for (const bad of [undefined, null, "", "x y", "a".repeat(80), { id: "t" }, 5]) await assert.rejects(() => purgeTenant(bad as never), /refusing an invalid tenant id/);
});
