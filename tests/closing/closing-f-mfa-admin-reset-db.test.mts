// Closing pass F item 5: admin-assisted MFA recovery (staff by owner/admin, tenant owner by platform owner, platform owner by CLI helper).
// Throwaway tenant (tag auda) + throwaway platform_owner user; purged at the end. Run: npx tsx --env-file=.env.local tests/closing/closing-f-mfa-admin-reset-db.test.mts
import assert from "node:assert/strict";
import fs from "node:fs";
const H = await import("../helpers/audit-a.mts");
const { withTenantContext, withPlatformContext } = await import("../../lib/auth-db");
const { prisma } = await import("../../lib/prisma");
const { resetStaffMfa, resetTenantOwnerMfa, resetPlatformOwnerMfa } = await import("../../lib/mfa-admin-reset");
const { hashRecoveryCode } = await import("../../lib/mfa-recovery");

const A = await H.seedTenant("business", [10], [50]);
const B = await H.seedTenant("business", [10], [50]);
let failures = 0;
const check = async (n: string, f: () => Promise<void>) => {
  try { await f(); console.log("  ok  ", n); } catch (e) { failures++; console.log("  FAIL", n, String((e as Error).stack).split(/\r?\n/).slice(0, 5).join(" | ")); }
};
const TO = { timeout: 120_000, maxWait: 30_000 };
const enrol = (T: string, ids: string[]) =>
  withTenantContext(T, async (tx) => {
    for (const id of ids) {
      await tx.user.update({ where: { id }, data: { mfaEnabled: true, mfaSecret: "enc:x" } });
      await tx.mfaRecoveryCode.create({ data: { userId: id, codeHash: hashRecoveryCode(id, "abcde-fghjk") } });
    }
  }, TO);
const state = (T: string, id: string) =>
  withTenantContext(T, async (tx) => ({
    u: await tx.user.findUniqueOrThrow({ where: { id }, select: { mfaEnabled: true, mfaSecret: true, sessionVersion: true, passwordHash: true } }),
    codes: await tx.mfaRecoveryCode.count({ where: { userId: id } }),
  }), TO);
const ownerAct = { id: A.owner, name: "o", email: "o@x", roles: ["tenant_owner"] };
const adminAct = { id: A.admin, name: "a", email: "a@x", roles: ["tenant_admin"] };
await enrol(A.T, [A.owner, A.admin, A.om, A.pm]);

await check("owner resets staff MFA: secret+codes cleared, sessions revoked, password kept, audited", async () => {
  const before = await state(A.T, A.om);
  const r = await H.retrying(() => resetStaffMfa({ tenantId: A.T, actor: ownerAct, targetUserId: A.om }));
  assert.equal(r.ok, true);
  const s = await state(A.T, A.om);
  assert.equal(s.u.mfaEnabled, false); assert.equal(s.u.mfaSecret, null); assert.equal(s.codes, 0);
  assert.equal(s.u.sessionVersion, before.u.sessionVersion + 1); assert.equal(s.u.passwordHash, before.u.passwordHash);
  const log = await withTenantContext(A.T, (tx) => tx.auditLog.findFirst({ where: { tenantId: A.T, action: "account_mfa_reset_by_admin", targetId: A.om } }), TO);
  assert.ok(log && log.actorUserId === A.owner);
});
await check("repeat reset -> not_enrolled; self -> self; unknown -> not_found", async () => {
  assert.deepEqual(await H.retrying(() => resetStaffMfa({ tenantId: A.T, actor: ownerAct, targetUserId: A.om })), { ok: false, reason: "not_enrolled" });
  assert.deepEqual(await H.retrying(() => resetStaffMfa({ tenantId: A.T, actor: ownerAct, targetUserId: A.owner })), { ok: false, reason: "self" });
  assert.deepEqual(await H.retrying(() => resetStaffMfa({ tenantId: A.T, actor: ownerAct, targetUserId: "nope" })), { ok: false, reason: "not_found" });
});
await check("admin cannot reset the owner or another admin; admin can reset a non-admin", async () => {
  assert.deepEqual(await H.retrying(() => resetStaffMfa({ tenantId: A.T, actor: adminAct, targetUserId: A.owner })), { ok: false, reason: "forbidden" });
  assert.equal((await state(A.T, A.owner)).u.mfaEnabled, true);
  assert.equal((await H.retrying(() => resetStaffMfa({ tenantId: A.T, actor: adminAct, targetUserId: A.pm }))).ok, true);
});
await check("customers and other tenants' users are never reset", async () => {
  assert.deepEqual(await H.retrying(() => resetStaffMfa({ tenantId: A.T, actor: ownerAct, targetUserId: A.c1 })), { ok: false, reason: "not_found" });
  assert.deepEqual(await H.retrying(() => resetStaffMfa({ tenantId: B.T, actor: { ...ownerAct, id: B.owner }, targetUserId: A.admin })), { ok: false, reason: "not_found" });
  assert.equal((await state(A.T, A.admin)).u.mfaEnabled, true);
});
await check("platform owner resets a tenant owner (audited at platform level, other tenant untouched)", async () => {
  await enrol(B.T, [B.owner]);
  const act = { id: "platform_actor_closingf", name: "po", email: "po@x" };
  const r = await H.retrying(() => resetTenantOwnerMfa({ tenantId: A.T, actor: act }));
  assert.equal(r.ok, true);
  const s = await state(A.T, A.owner);
  assert.equal(s.u.mfaEnabled, false); assert.equal(s.codes, 0);
  assert.equal((await state(B.T, B.owner)).u.mfaEnabled, true);
  const log = await withPlatformContext((tx) => tx.auditLog.findFirst({ where: { action: "account_mfa_reset_by_admin", targetId: A.owner } }));
  assert.ok(log && log.tenantId === null);
});
await check("platform owner CLI helper resets by email, rejects non-owner emails", async () => {
  const email = `closingf-${Date.now()}@closingf.invalid`;
  const u = await withPlatformContext((tx) => tx.user.create({ data: { tenantId: null, roles: ["platform_owner"], name: "cf po", email, passwordHash: "x", mfaEnabled: true, mfaSecret: "enc:x" } }), TO);
  try {
    assert.deepEqual(await resetPlatformOwnerMfa({ email: "nobody@closingf.invalid", operator: "t" }), { ok: false, reason: "not_found" });
    assert.deepEqual(await resetPlatformOwnerMfa({ email: `x${A.admin}@a.invalid`, operator: "t" }), { ok: false, reason: "not_found" });
    assert.equal((await resetPlatformOwnerMfa({ email: email.toUpperCase(), operator: "tester" })).ok, true);
    const after = await withPlatformContext((tx) => tx.user.findUniqueOrThrow({ where: { id: u.id }, select: { mfaEnabled: true, mfaSecret: true } }));
    assert.equal(after.mfaEnabled, false); assert.equal(after.mfaSecret, null);
  } finally {
    await withPlatformContext(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.audit_retention', 'on', true)`;
      await tx.auditLog.deleteMany({ where: { targetId: u.id } }).catch(() => undefined);
      await tx.user.delete({ where: { id: u.id } }).catch(() => undefined);
    }, TO).catch(() => undefined);
  }
});
await check("routes + script exist, are guarded and CSRF-wrapped", async () => {
  const staff = fs.readFileSync("app/api/dashboard/staff/[id]/mfa-reset/route.ts", "utf8");
  assert.ok(/guardDashboardRoute\(\["tenant_owner", "tenant_admin"\]/.test(staff) && /withCsrfCheck/.test(staff));
  const sa = fs.readFileSync("app/api/super-admin/tenants/[id]/owner-mfa-reset/route.ts", "utf8");
  assert.ok(/guardSuperAdminRoute\(\["platform_owner"\]\)/.test(sa) && /enforceStepUp/.test(sa) && /demoTenantGuard/.test(sa));
  assert.ok(fs.readFileSync("scripts/db/reset-platform-owner-mfa.mts", "utf8").includes('CONFIRM !== "yes"'));
  assert.ok(fs.existsSync("../docs/MFA-RECOVERY-RUNBOOK.md"));
});

for (const fx of [A, B]) await H.purgeAll(fx.T).catch((e) => console.log("purge", e));
const left = await prisma.tenant.count({ where: { id: { in: [A.T, B.T] } } });
console.log("tenants left:", left, "failures:", failures);
await prisma.$disconnect();
process.exit(failures || left ? 1 : 0);
