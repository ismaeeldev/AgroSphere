// SA-012 (SRS 5.1.6a): platform MFA reset / enrolment must kill every OTHER session of the account (sessionVersion bump), keep the
// operator's own session usable for re-enrolment, and clear/stamp Session.mfaVerifiedAt. Real Neon, real route handlers.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-a-mfa-revocation-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { installCookieJar, jar, createPlatformUser, mkSession, callPlatform, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";

installCookieJar();

describe("SA-012 platform MFA reset/enrol revoke other sessions", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withPlatformContext } = await import("../../lib/auth-db");
  const { requireSession } = await import("../../lib/guards/require-session");
  const { generateSecret, generate } = await import("otplib");
  const { hashSessionToken } = await import("../../lib/auth/session-token");
  const { encrypt } = await import("../../lib/encryption");
  const { MFA_PENDING_COOKIE_NAME } = await import("../../lib/mfa-pending-cookie");
  const reset = await import("../../app/api/platform/mfa/reset/route");
  const verify = await import("../../app/api/platform/mfa/verify/route");
  const secret = generateSecret();
  let uid = "";
  let current: Awaited<ReturnType<typeof mkSession>>;
  let other: Awaited<ReturnType<typeof mkSession>>;
  let impers: Awaited<ReturnType<typeof mkSession>>;
  const pw = "Correct-Horse-Battery-9";

  before(async () => {
    const u = await createPlatformUser(["platform_owner"], { password: pw, mfaSecretPlain: secret });
    uid = u.id;
    current = await mkSession(uid, { mfaVerifiedAt: new Date() });
    other = await mkSession(uid, { mfaVerifiedAt: new Date() });
    impers = await mkSession(uid, { isImpersonation: true });
  });
  after(async () => {
    await cleanupPlatformUsers();
    await prisma.$disconnect();
  });

  it("reset: wrong password and missing TOTP change nothing", async () => {
    jar.platform = current.raw;
    const bad = await callPlatform(reset, "POST", "/api/platform/mfa/reset", { cookie: current.raw, body: { password: "nope" } });
    assert.equal(bad.status, 401);
    const noTotp = await callPlatform(reset, "POST", "/api/platform/mfa/reset", { cookie: current.raw, body: { password: pw } });
    assert.equal(noTotp.status, 400);
    assert.equal(noTotp.json.error, "totp_required");
    const u = await withPlatformContext((tx) => tx.user.findUnique({ where: { id: uid }, select: { sessionVersion: true, mfaEnabled: true } }));
    assert.deepEqual(u, { sessionVersion: 1, mfaEnabled: true });
  });

  it("reset: success bumps sessionVersion, deletes every other session (incl. impersonation), keeps the current one MFA-unverified", async () => {
    jar.platform = current.raw;
    const code = await generate({ secret });
    const ok = await callPlatform(reset, "POST", "/api/platform/mfa/reset", { cookie: current.raw, body: { password: pw, totp: code } });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const u = await withPlatformContext((tx) => tx.user.findUnique({ where: { id: uid }, select: { sessionVersion: true, mfaEnabled: true, mfaSecret: true } }));
    assert.equal(u?.mfaEnabled, false);
    assert.equal(u?.mfaSecret, null);
    assert.equal(u?.sessionVersion, 2);
    assert.equal(await prisma.session.count({ where: { sessionToken: { in: [hashSessionToken(other.raw), hashSessionToken(impers.raw)] } } }), 0, "other + impersonation sessions deleted");
    const cur = await prisma.session.findUnique({ where: { sessionToken: hashSessionToken(current.raw) } });
    assert.equal(cur?.sessionVersionAtCreation, 2);
    assert.equal(cur?.mfaVerifiedAt, null);
    jar.platform = other.raw;
    await assert.rejects(() => requireSession("platform"), (e: { type?: string }) => e?.type === "unauthenticated");
    jar.platform = current.raw;
    assert.equal((await requireSession("platform")).session.user.id, uid);
  });

  it("a stale (revoked) cookie cannot call reset/verify any more (route enforces revocation, not just session existence)", async () => {
    const stale = await mkSession(uid, { sessionVersionAtCreation: 1 });
    jar.platform = stale.raw;
    const r = await callPlatform(reset, "POST", "/api/platform/mfa/reset", { cookie: stale.raw, body: { password: pw } });
    assert.equal(r.status, 401);
    jar.platform = (await mkSession(uid, { sessionVersionAtCreation: 1 })).raw;
    const v = await callPlatform(verify, "POST", "/api/platform/mfa/verify", { cookie: jar.platform, body: { token: "123456" } });
    assert.equal(v.status, 401);
  });

  it("enrolment verify: kills sessions created in between, stamps THIS session MFA-verified", async () => {
    const bystander = await mkSession(uid, { sessionVersionAtCreation: 2 });
    const newSecret = generateSecret();
    const code = await generate({ secret: newSecret });
    jar.platform = current.raw;
    const ok = await callPlatform(verify, "POST", "/api/platform/mfa/verify", {
      cookie: current.raw,
      body: { token: code },
      headers: { cookie: `agrosphere.platform-session-token=${current.raw}; ${MFA_PENDING_COOKIE_NAME}=${encodeURIComponent(encrypt(newSecret))}` },
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const u = await withPlatformContext((tx) => tx.user.findUnique({ where: { id: uid }, select: { sessionVersion: true, mfaEnabled: true } }));
    assert.deepEqual(u, { sessionVersion: 3, mfaEnabled: true });
    assert.equal(await prisma.session.count({ where: { sessionToken: { in: [hashSessionToken(bystander.raw)] } } }), 0);
    const cur = await prisma.session.findUnique({ where: { sessionToken: hashSessionToken(current.raw) } });
    assert.equal(cur?.sessionVersionAtCreation, 3);
    assert.ok(cur?.mfaVerifiedAt, "current session MFA-verified");
    assert.equal((await requireSession("platform")).mfaVerified, true);
  });
});
