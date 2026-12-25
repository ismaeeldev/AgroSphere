// F-102 (real Neon, THROWAWAY tenants, purged): withdrawing a pending application rejects it, frees its subdomain for a new application, audits it, and is refused for non-pending or repeat calls.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const R = await import("../helpers/r12i.mts");
const { withdrawApplication, WITHDRAWN_REASON } = await import("../../lib/applications/withdraw");
const made: string[] = [];
const mk = async (status: "pending" | "active") => {
  const sub = `f102-${status}-${Date.now().toString(36)}`;
  const id = await R.createTenant(sub, "startup", `F102 ${status}`);
  await prisma.tenant.update({ where: { id }, data: { status } });
  made.push(id);
  return { id, sub };
};
after(async () => { for (const id of made) await R.purgeTenant(id); await prisma.$disconnect(); });
describe("F-102 withdraw application", () => {
  it("pending -> rejected (withdrawn), subdomain freed, second call refused", async () => {
    const t = await mk("pending");
    assert.deepEqual(await withdrawApplication(t.id), { withdrawn: true });
    const row = await prisma.tenant.findUniqueOrThrow({ where: { id: t.id }, select: { status: true, rejectionReason: true, subdomain: true } });
    assert.equal(row.status, "rejected");
    assert.equal(row.rejectionReason, WITHDRAWN_REASON);
    assert.notEqual(row.subdomain, t.sub, "the name is released");
    assert.equal(await prisma.tenant.count({ where: { subdomain: t.sub } }), 0);
    assert.deepEqual(await withdrawApplication(t.id), { withdrawn: false });
  });
  it("an approved store cannot be withdrawn; wiring", async () => {
    const t = await mk("active");
    assert.deepEqual(await withdrawApplication(t.id), { withdrawn: false });
    assert.equal((await prisma.tenant.findUniqueOrThrow({ where: { id: t.id }, select: { status: true } })).status, "active");
    const r = readFileSync(new URL("../../app/api/get-started/withdraw/route.ts", import.meta.url), "utf8");
    assert.ok(r.includes("verifyStatusToken") && r.includes("withCsrfCheck(null") && r.includes("ratelimit:application-withdraw") && r.includes("withdrawApplication("));
    assert.ok(readFileSync(new URL("../../app/(marketing)/get-started/status/page.tsx", import.meta.url), "utf8").includes("<WithdrawApplicationButton token={token} />"));
  });
});
