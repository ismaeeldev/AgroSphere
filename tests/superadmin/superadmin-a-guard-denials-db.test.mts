// NOTE: the round-trip assertion needs DEBUG_DB_TRACE=1
// Platform guard denial paths after the single-round-trip merge: revoked sessionVersion, expired, removed roles, wrong role, stale/absent MFA,
// unenrolled MFA, impersonation row replay, and exactly one DB round trip on the happy path. Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-a-guard-denials-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { installCookieJar, jar, createPlatformUser, mkSession, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";

installCookieJar();
describe("platform guard denials", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withPlatformContext } = await import("../../lib/auth-db");
  const { guardSuperAdminRoute } = await import("../../lib/guards");
  const { generateSecret } = await import("otplib");
  const { withTrace } = await import("../../lib/db/trace");
  let owner: { id: string }; let staff: { id: string };
  const deny = async (type: string, roles: ("platform_owner" | "platform_staff")[] = ["platform_owner", "platform_staff"]) =>
    assert.rejects(() => guardSuperAdminRoute(roles), (e: { type?: string }) => e?.type === type, type);
  before(async () => { owner = await createPlatformUser(["platform_owner"], { mfaSecretPlain: generateSecret() }); staff = await createPlatformUser(["platform_staff"], { mfaSecretPlain: generateSecret() }); });
  after(async () => { await cleanupPlatformUsers(); await prisma.$disconnect(); });

  it("valid session passes", async () => {
    jar.platform = (await mkSession(owner.id, { mfaVerifiedAt: new Date() })).raw;
    assert.equal((await guardSuperAdminRoute(["platform_owner"])).session?.user.id, owner.id);
  });
  it("happy path costs one database round trip", async () => {
    await guardSuperAdminRoute(["platform_owner"]);
    const r = await withTrace("g", () => guardSuperAdminRoute(["platform_owner"]));
    assert.equal(r.scope.roundTrips, 1);
  });
  it("wrong role is forbidden", async () => {
    jar.platform = (await mkSession(staff.id, { mfaVerifiedAt: new Date() })).raw;
    await deny("forbidden", ["platform_owner"]);
  });
  it("expired session is unauthenticated", async () => {
    jar.platform = (await mkSession(owner.id, { mfaVerifiedAt: new Date(), expires: new Date(Date.now() - 1000) })).raw;
    await deny("unauthenticated");
  });
  it("stale or absent MFA verification is unauthenticated", async () => {
    jar.platform = (await mkSession(owner.id, { mfaVerifiedAt: new Date(Date.now() - 48 * 3600_000) })).raw;
    await deny("unauthenticated");
    jar.platform = (await mkSession(owner.id)).raw;
    await deny("unauthenticated");
  });
  it("unenrolled account gets mfa_required", async () => {
    const u = await createPlatformUser(["platform_owner"]);
    jar.platform = (await mkSession(u.id)).raw;
    await deny("mfa_required");
  });
  it("impersonation row replayed as platform cookie is rejected", async () => {
    jar.platform = (await mkSession(owner.id, { isImpersonation: true, mfaVerifiedAt: new Date() })).raw;
    await deny("unauthenticated");
  });
  it("revoked sessionVersion and removed roles are rejected on the very next request", async () => {
    const s = await mkSession(owner.id, { mfaVerifiedAt: new Date() });
    jar.platform = s.raw;
    await guardSuperAdminRoute(["platform_owner"]);
    await withPlatformContext((tx) => tx.user.update({ where: { id: owner.id }, data: { sessionVersion: { increment: 1 } } }));
    await deny("unauthenticated");
    const v = (await withPlatformContext((tx) => tx.user.findUnique({ where: { id: owner.id }, select: { sessionVersion: true } })))!.sessionVersion;
    jar.platform = (await mkSession(owner.id, { mfaVerifiedAt: new Date(), sessionVersionAtCreation: v })).raw;
    await guardSuperAdminRoute(["platform_owner"]);
    await withPlatformContext((tx) => tx.user.update({ where: { id: owner.id }, data: { roles: [] } }));
    await deny("forbidden");
  });
  it("unknown cookie is unauthenticated", async () => {
    jar.platform = "f".repeat(48);
    await deny("unauthenticated");
  });
});
