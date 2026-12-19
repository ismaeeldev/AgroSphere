// F-102 (real Neon, THROWAWAY tenants, purged): the applicant can correct the owner email and plan of a PENDING application; non-pending is refused; audit row written.
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const R = await import("../helpers/r12i.mts");
const { updatePendingApplication } = await import("../../lib/applications/update-pending");
const made: string[] = [];
const mk = async (status: "pending" | "active") => {
  const id = await R.createTenant(`f102u-${status}-${Date.now().toString(36)}`, "startup", `F102U ${status}`);
  await prisma.tenant.update({ where: { id }, data: { status, ownerEmail: "old-owner@example.com" } });
  made.push(id);
  return id;
};
after(async () => { for (const id of made) await R.purgeTenant(id); await prisma.$disconnect(); });
describe("F-102 correct a pending application", () => {
  it("changes email and plan, audits both, no-op is not an error", async () => {
    const id = await mk("pending");
    const r = await updatePendingApplication(id, { ownerEmail: "New-Owner@Example.com", plan: "business" });
    assert.ok(r.updated && r.emailChanged && r.planChanged && r.ownerEmail === "new-owner@example.com" && r.previousEmail === "old-owner@example.com");
    const row = await prisma.tenant.findUniqueOrThrow({ where: { id }, select: { ownerEmail: true, plan: true } });
    assert.equal(row.ownerEmail, "new-owner@example.com");
    assert.equal(row.plan, "business");
    const { withPlatformContext } = await import("../../lib/auth-db");
    const audit = await withPlatformContext((tx) => tx.auditLog.findFirst({ where: { targetId: id, action: "tenant_edited" } }));
    assert.ok(audit, "audit row");
    const same = await updatePendingApplication(id, { plan: "business" });
    assert.ok(same.updated && !same.emailChanged && !same.planChanged);
  });
  it("refuses an approved store; wiring present", async () => {
    const id = await mk("active");
    assert.deepEqual(await updatePendingApplication(id, { plan: "business" }), { updated: false });
    assert.equal((await prisma.tenant.findUniqueOrThrow({ where: { id }, select: { plan: true } })).plan, "startup");
    const route = readFileSync(new URL("../../app/api/get-started/update/route.ts", import.meta.url), "utf8");
    assert.ok(route.includes("verifyStatusToken") && route.includes("withCsrfCheck(null") && route.includes("ratelimit:application-update") && route.includes("previousEmail"));
    assert.ok(readFileSync(new URL("../../app/(marketing)/get-started/status/page.tsx", import.meta.url), "utf8").includes("<EditApplicationForm"));
  });
});
