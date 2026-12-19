// Audit B SA-045: registry evidence is server-validated (type + 500 char cap) BEFORE any write; a pending throwaway tenant stays pending.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-b-registry-evidence-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { installCookieJar, jar, createPlatformUser, mkSession, callPlatform, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";

installCookieJar();
describe("approve registry evidence validation", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { hashSessionToken } = await import("../../lib/auth/session-token");
  const { issueStepUpToken } = await import("../../lib/guards/require-recent-mfa");
  const { generateSecret } = await import("otplib");
  const approve = await import("../../app/api/super-admin/tenants/[id]/approve/route");
  let tid = "", uid = "", raw = "";
  before(async () => {
    tid = (await prisma.tenant.create({ data: { name: "SAB evidence", subdomain: `sabev${Date.now().toString(36)}`, businessCategory: "Synthetic test data", status: "pending", plan: "startup", ownerName: "O", ownerEmail: "o@sab.example.test" }, select: { id: true } })).id;
    uid = (await createPlatformUser(["platform_owner"], { mfaSecretPlain: generateSecret() })).id;
    raw = (await mkSession(uid, { mfaVerifiedAt: new Date() })).raw;
    jar.platform = raw;
  });
  after(async () => {
    await prisma.tenant.deleteMany({ where: { id: tid } }).catch(() => 0);
    await cleanupPlatformUsers();
    await prisma.$disconnect();
  });
  const call = (body: unknown) =>
    callPlatform(approve, "POST", "/x", { cookie: raw, body, params: { id: tid }, headers: { cookie: `agrosphere.platform-session-token=${raw}; agrosphere.platform-mfa-stepup=${encodeURIComponent(issueStepUpToken(uid, hashSessionToken(raw)))}` } });
  const all = { trademark: true, registry: true, regulatory: true };
  it("oversize and non-string evidence are 400 and nothing is approved", async () => {
    for (const ev of ["x".repeat(501), 42, { a: 1 }, ["x"]]) {
      const r = await call({ checklist: all, registryEvidence: ev });
      assert.equal(r.status, 400, JSON.stringify(ev).slice(0, 30));
      assert.equal(r.json.error, "invalid_input");
    }
    assert.equal((await prisma.tenant.findUnique({ where: { id: tid }, select: { status: true } }))!.status, "pending");
  });
});
