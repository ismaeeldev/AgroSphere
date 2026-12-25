// Audit B-007 (closing pass F: REAL route handlers, not source text). A soft-deleted pending application must not be approved, rejected or
// sent an invite: the REAL approve / reject / resend-invite POST handlers run against a throwaway tenant (deletedAt set) with a real platform
// owner session + step-up token. Asserts the HTTP refusal AND that no state changed (status, no owner user, no audit row, no mail).
// Run: npx tsx --env-file=.env.local tests/audit/audit-b-lifecycle-guards.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { installCookieJar, jar, createPlatformUser, mkSession, callPlatform, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";

installCookieJar();

describe("B-007 soft-deleted tenants are not reviewable", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { hashSessionToken } = await import("../../lib/auth/session-token");
  const { issueStepUpToken } = await import("../../lib/guards/require-recent-mfa");
  const { generateSecret } = await import("otplib");
  const { resend } = await import("../../lib/resend");
  const sent: unknown[] = [];
  (resend.emails as unknown as { send: unknown }).send = async (p: unknown) => { sent.push(p); return { data: { id: "cap" }, error: null }; };
  const approve = await import("../../app/api/super-admin/tenants/[id]/approve/route");
  const reject = await import("../../app/api/super-admin/tenants/[id]/reject/route");
  const resendInvite = await import("../../app/api/super-admin/tenants/[id]/resend-invite/route");
  let tid = "";
  let uid = "";
  let raw = "";
  const ownerEmail = `o-${Date.now().toString(36)}@b007.example.test`;
  before(async () => {
    const t = await prisma.tenant.create({ data: { name: "B-007 deleted pending", subdomain: `b007${Date.now().toString(36)}`, businessCategory: "Synthetic test data", status: "pending", plan: "startup", ownerName: "O", ownerEmail, deletedAt: new Date() }, select: { id: true } });
    tid = t.id;
    const u = await createPlatformUser(["platform_owner"], { mfaSecretPlain: generateSecret() });
    uid = u.id;
    raw = (await mkSession(uid, { mfaVerifiedAt: new Date() })).raw;
    jar.platform = raw;
  });
  after(async () => {
    await prisma.tenant.deleteMany({ where: { id: tid } }).catch(() => 0);
    await cleanupPlatformUsers();
    console.log("tenant left:", await prisma.tenant.count({ where: { id: tid } }));
    await prisma.$disconnect();
  });
  const call = (mod: unknown, body: unknown) =>
    callPlatform(mod, "POST", "/x", { cookie: raw, body, params: { id: tid }, headers: { cookie: `agrosphere.platform-session-token=${raw}; agrosphere.platform-mfa-stepup=${encodeURIComponent(issueStepUpToken(uid, hashSessionToken(raw)))}` } });
  const unchanged = async () => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tid }, select: { status: true } });
    assert.equal(t.status, "pending");
    assert.equal(await prisma.user.count({ where: { email: ownerEmail } }), 0, "no owner user created");
    assert.equal(await prisma.auditLog.count({ where: { targetId: tid } }), 0, "no audit row written");
    assert.equal(sent.length, 0, "no mail sent");
  };

  it("approve with a complete checklist is refused (409) and changes nothing", async () => {
    const r = await call(approve, { checklist: { trademark: true, registry: true, regulatory: true } });
    assert.equal(r.status, 409, JSON.stringify(r.json));
    await unchanged();
  });
  it("reject with a valid reason is refused (409) and changes nothing", async () => {
    const r = await call(reject, { reason: "This is a valid rejection reason." });
    assert.equal(r.status, 409, JSON.stringify(r.json));
    await unchanged();
  });
  it("resend-invite is refused (409 tenant_deleted) and sends nothing", async () => {
    const r = await call(resendInvite, {});
    assert.equal(r.status, 409, JSON.stringify(r.json));
    assert.equal(r.json.error, "tenant_deleted");
    await unchanged();
  });
  it("control: the same approve on a NON-deleted pending tenant is not refused for deletion (guard is the deletedAt clause)", async () => {
    await prisma.tenant.update({ where: { id: tid }, data: { deletedAt: null } });
    const r = await call(approve, { checklist: { trademark: false, registry: true, regulatory: true } });
    assert.equal(r.status, 400); // incomplete checklist: proves the handler reaches validation for a live tenant and writes nothing
    assert.equal(r.json.error, "checklist_incomplete");
  });
});
