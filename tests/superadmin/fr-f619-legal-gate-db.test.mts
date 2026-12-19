// F-124 / F-619: loadLegalGate against the real DB: a tenant with no acceptance row is behind; after the owner accepts, it is up to date.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
test("accept clears the gate", async () => {
  const { loadLegalGate, recordOwnerAcceptance } = await import("../../lib/legal-gate");
  const { currentLegalVersions } = await import("../../lib/legal-acceptance");
  const v = await currentLegalVersions();
  if (v.terms === null || v.privacy === null || v.dpa === null) return; // no published documents in this database: nothing to accept
  const run = Date.now().toString(36);
  const T = await createTenant(`f619-${run}`, "standard", `F619 ${run}`);
  try {
    const before = await loadLegalGate(T);
    assert.equal(before.needsAcceptance, true);
    assert.equal(before.behind.length, 3);
    assert.equal(before.blocking, false, "a tenant created just now gets the grace period");
    await recordOwnerAcceptance(T, { id: "owner-x", name: "Owner" });
    const after = await loadLegalGate(T);
    assert.equal(after.needsAcceptance, false);
  } finally { await purgeTenant(T).catch(() => undefined); }
});
