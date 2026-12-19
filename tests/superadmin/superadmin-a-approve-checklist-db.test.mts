// SA-021 / SRS 2.2.1 step 2: the approve route REQUIRES all three review checks server-side. Refusals happen before any write, so a pending
// throwaway tenant stays pending. Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-a-approve-checklist-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { installCookieJar, jar, createPlatformUser, mkSession, callPlatform, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";

installCookieJar();

describe("approve requires the review checklist", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { hashSessionToken } = await import("../../lib/auth/session-token");
  const { issueStepUpToken } = await import("../../lib/guards/require-recent-mfa");
  const { generateSecret } = await import("otplib");
  const approve = await import("../../app/api/super-admin/tenants/[id]/approve/route");
  let tid = "";
  let uid = "";
  let raw = "";
  before(async () => {
    const t = await prisma.tenant.create({ data: { name: "SA-A approve gate", subdomain: `saaap${Date.now().toString(36)}`, businessCategory: "Synthetic test data", status: "pending", plan: "startup", ownerName: "O", ownerEmail: "o@saa.example.test" }, select: { id: true } });
    tid = t.id;
    const u = await createPlatformUser(["platform_owner"], { mfaSecretPlain: generateSecret() });
    uid = u.id;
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

  it("empty, partial, truthy-but-not-true and malformed checklists are 400 and leave the tenant pending", async () => {
    for (const body of [{}, { checklist: {} }, { checklist: { trademark: true, registry: true } }, { checklist: { trademark: true, registry: true, regulatory: "true" } }, { checklist: { trademark: 1, registry: 1, regulatory: 1 } }, { checklist: "yes" }, null]) {
      const r = await call(body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.json.error, "checklist_incomplete");
    }
    const t = await prisma.tenant.findUnique({ where: { id: tid }, select: { status: true } });
    assert.equal(t?.status, "pending");
    assert.equal(await prisma.user.count({ where: { email: "o@saa.example.test" } }).catch(() => 0), 0);
  });

  // F-104: a complete checklist is still refused (409, nothing written) while the applicant has not confirmed the owner email and the reviewer has not attested.
  it("an unconfirmed owner email blocks approval before any write", async () => {
    const r = await call({ checklist: { trademark: true, registry: true, regulatory: true } });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, "owner_email_unconfirmed");
    const t = await prisma.tenant.findUnique({ where: { id: tid }, select: { status: true } });
    assert.equal(t?.status, "pending");
  });
});
