// F-3005: a late 401 from a call that used the OLD key must not mark a key the owner just pasted as invalid. Real DB, one throwaway tenant, no email path.
// Run: npx tsx --env-file=.env.local --test --test-force-exit tests/ai-rag/fr-f3005-late-failure-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

const { withTenantContext } = await import("../../lib/auth-db");
const { markKeyStatus } = await import("../../lib/ai/byok/key-service");

describe("F-3005 markKeyStatus with the failing key's last 4", () => {
  let T = "";
  before(async () => {
    T = await createTenant("f3005" + Date.now().toString(36), "business", "f3005 test");
    await withTenantContext(T, (tx) => tx.tenantAiKey.create({ data: { tenantId: T, provider: "openai", ciphertext: "x", keyVersion: 1, last4: "NEW1", status: "valid" } }));
  });
  after(async () => {
    if (T) await purgeTenant(T);
  });
  it("a failure of the old key (other last 4) leaves the new key valid", async () => {
    const changed = await markKeyStatus(T, "openai", "invalid", "OLD0");
    assert.equal(changed, false);
    const row = await withTenantContext(T, (tx) => tx.tenantAiKey.findUnique({ where: { tenantId_provider: { tenantId: T, provider: "openai" } }, select: { status: true } }));
    assert.equal(row?.status, "valid");
  });
});
