// F-627: an override past its expiry stops granting the feature; an unexpired one grants it; the reason is stored.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
test("expired override no longer applies", async () => {
  const { withTenantContext, withPlatformContext } = await import("../../lib/auth-db");
  const { setTenantOverride, resolveTenantFlagOverride, setOverrideCacheForTests } = await import("../../lib/platform-settings/flag-overrides");
  const { overridableFeatureError } = await import("../../lib/platform-settings/flag-rollout");
  const { rowDef, MATRIX_ROWS } = await import("../../lib/billing/feature-matrix");
  const key = MATRIX_ROWS.map((r) => r.key).find((k) => overridableFeatureError(rowDef(k)) === null) ?? "chatbot";
  setOverrideCacheForTests(null);
  const run = Date.now().toString(36);
  const T = await createTenant(`f627-${run}`, "startup", `F627 ${run}`);
  try {
    const actor = { id: null, name: "system:test" };
    const bad = await setTenantOverride(T, key, true, actor, {});
    assert.equal(bad.ok, false, "ON without reason/expiry refused");
    const ok = await setTenantOverride(T, key, true, actor, { reason: "pilot agreed with the owner", expiresAt: new Date(Date.now() + 5 * 86_400_000) });
    assert.equal(ok.ok, true, JSON.stringify(ok));
    assert.deepEqual(await resolveTenantFlagOverride(T, key), { enabled: true, source: "override" });
    const row = await withTenantContext(T, (tx) => tx.featureFlagTenantOverride.findFirstOrThrow({ where: { tenantId: T, featureKey: key } }));
    assert.equal(row.reason, "pilot agreed with the owner");
    await withPlatformContext((tx) => tx.featureFlagTenantOverride.update({ where: { id: row.id }, data: { expiresAt: new Date(Date.now() - 1000) } }));
    assert.equal(await resolveTenantFlagOverride(T, key), null, "expired override grants nothing");
  } finally { await purgeTenant(T).catch(() => undefined); }
});
