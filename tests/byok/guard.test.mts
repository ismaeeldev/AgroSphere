// Focused guard test (also the target of the impersonation mutation check): roles + impersonation on the AI key/usage routes.
// Run: npx tsx --env-file=.env.local tests/byok/guard.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { actAs, isolated, call, installSessionStub, createTenant, purgeTenant } from "../helpers/r12i.mts";

process.env.AI_KEY_MASTER_KEY_V1 = randomBytes(32).toString("base64");
process.env.AI_KEY_MASTER_VERSION = "1";
installSessionStub();
const { prisma } = await import("../../lib/prisma");
const keysRoute = await import("../../app/api/dashboard/ai/keys/route");
const usageRoute = await import("../../app/api/dashboard/ai/usage/route");
const stamp = Date.now().toString(36);
const sub = `byokg${stamp}`;
let T = "";
const as = (roles: string[], method: string, mod: unknown, imp = false, body?: unknown) =>
  isolated(async () => { actAs({ id: `u-${roles[0]}`, tenantId: T, roles, isImpersonation: imp } as never); return call(mod, { method, tenantId: T, subdomain: sub, origin: `http://${sub}.localhost:3000`, body }); });
before(async () => { T = await createTenant(sub, "business", "byok guard"); });
after(async () => {
  if (T) await purgeTenant(T).catch(() => 0);
  await prisma.$disconnect();
  setTimeout(() => process.exit(process.exitCode ?? 0), 90000);
});
describe("AI routes: roles and impersonation", () => {
  it("owner and admin read, finance and order manager are refused", async () => {
    assert.equal((await as(["tenant_owner"], "GET", keysRoute)).status, 200);
    assert.equal((await as(["tenant_admin"], "GET", usageRoute)).status, 200);
    assert.equal((await as(["finance_manager"], "GET", keysRoute)).status, 403);
    assert.equal((await as(["order_manager"], "GET", usageRoute)).status, 403);
  });
  it("an impersonation session is refused for GET, PUT and DELETE on both routes", async () => {
    for (const [mod, name] of [[keysRoute, "keys"], [usageRoute, "usage"]] as const)
      for (const m of ["GET", "PUT", "DELETE"]) {
        if (name === "usage" && m === "DELETE") continue;
        const r = await as(["tenant_owner"], m, mod, true, { provider: "openai", key: "sk-" + "a".repeat(40) });
        assert.equal(r.status, 403, `${name} ${m} -> ${r.status}`);
      }
  });
});
