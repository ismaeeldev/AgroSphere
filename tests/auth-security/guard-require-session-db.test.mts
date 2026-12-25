// Real Neon (tag r12j): revocation and guard behaviour of lib/guards/require-session.ts with the REAL NextAuth session layer.
// Only next/headers is stubbed (cookies + request headers), so auth(), the session callback, the Prisma adapter, RLS and the
// guard pipeline all run for real. Throwaway tenant, users and sessions are created here and removed at the end.
// Run: npx tsx --env-file=.env.local tests/auth-security/guard-require-session-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import { randomBytes } from "node:crypto";
import { hashSessionToken } from "../../lib/auth/session-token";

const TAG = "r12j";
const sub = `${TAG}${Date.now().toString(36)}`;
const cookieJar: { tenant?: string; platform?: string } = {};

// next/headers is replaced IN THE REQUIRE CACHE (before anything imports it), so both our code and the ESM next-auth package see the fake.
import { createRequire } from "node:module";
const req = createRequire(import.meta.url);
const realHeaders = req("next/headers");
const names = (): Record<string, string | undefined> => ({
  "agrosphere.tenant-session-token": cookieJar.tenant,
  "agrosphere.platform-session-token": cookieJar.platform,
});
const fakeStore = () => {
  const n = names();
  return {
    get: (k: string) => (n[k] ? { name: k, value: n[k] } : undefined),
    getAll: () => Object.entries(n).filter(([, v]) => v).map(([name, value]) => ({ name, value })),
    has: (k: string) => !!n[k],
    set: () => undefined,
    delete: () => undefined,
  };
};
const fakeHeaders = () => new Headers({ cookie: Object.entries(names()).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join("; "), host: `${sub}.localhost:3000`, "x-forwarded-host": `${sub}.localhost:3000`, "x-forwarded-proto": "http" });
const resolved = req.resolve("next/headers");
req.cache[resolved]!.exports = { ...realHeaders, cookies: async () => fakeStore(), headers: async () => fakeHeaders() };
void Module;

const tok = () => randomBytes(24).toString("hex");
const future = () => new Date(Date.now() + 3600_000);

describe("requireSession revocation + guards on real Neon (r12j)", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext, withPlatformContext } = await import("../../lib/auth-db");
  const { requireSession } = await import("../../lib/guards/require-session");
  const { guardDashboardRoute } = await import("../../lib/guards");
  const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
  let tenantId = "";
  let ownerId = "";
  let platId = "";
  const rejects = async (fn: () => Promise<unknown>, type = "unauthenticated") => {
    await assert.rejects(fn, (e: { type?: string }) => e?.type === type, `expected GuardError ${type}`);
  };
  // Session.sessionToken stores HMAC(raw) (M-3): create with the hash, hand back the row with the RAW cookie value.
  const createSess = async (args: { data: Record<string, unknown> & { sessionToken: string } }) => {
    const raw = args.data.sessionToken;
    const row = await prisma.session.create({ data: { ...args.data, sessionToken: hashSessionToken(raw) } as never });
    return { ...row, sessionToken: raw };
  };
  const mkSession = (userId: string, extra: Record<string, unknown> = {}) =>
    createSess({ data: { sessionToken: tok(), userId, expires: future(), sessionVersionAtCreation: 1, ...extra } });

  before(async () => {
    tenantId = await createTenant(sub, "business", `${TAG} guard tenant`);
    ownerId = (await withTenantContext(tenantId, (tx) => tx.user.create({ data: { tenantId, roles: ["tenant_owner"], name: "R12j Owner", email: `owner@${sub}.example.test`, emailVerified: new Date(), mfaEnabled: true, sessionVersion: 1 }, select: { id: true } }))).id;
    platId = (await withPlatformContext((tx) => tx.user.create({ data: { tenantId: null, roles: ["platform_owner"], name: "R12j Platform", email: `plat@${sub}.example.test`, emailVerified: new Date(), mfaEnabled: true, sessionVersion: 1 }, select: { id: true } }))).id;
  });

  it("a valid tenant session passes and reports the user's MFA flag", async () => {
    const s = await mkSession(ownerId);
    cookieJar.tenant = s.sessionToken;
    const r = await requireSession("tenant");
    assert.equal(r.session.user.id, ownerId);
    assert.equal(r.freshMfaEnabled, true);
    assert.equal(r.mfaVerified, false);
    await guardDashboardRoute(["tenant_owner"], tenantId);
  });

  it("freshMfaEnabled follows the live user row (turned off -> false)", async () => {
    const s = await mkSession(ownerId);
    cookieJar.tenant = s.sessionToken;
    await withTenantContext(tenantId, (tx) => tx.user.update({ where: { id: ownerId }, data: { mfaEnabled: false } }));
    assert.equal((await requireSession("tenant")).freshMfaEnabled, false);
    await withTenantContext(tenantId, (tx) => tx.user.update({ where: { id: ownerId }, data: { mfaEnabled: true } }));
  });

  it("bumping User.sessionVersion (password reset path) rejects BOTH older sessions and signs them out", async () => {
    const s1 = await mkSession(ownerId);
    const s2 = await mkSession(ownerId);
    cookieJar.tenant = s1.sessionToken;
    await requireSession("tenant"); // both valid before the bump
    cookieJar.tenant = s2.sessionToken;
    await requireSession("tenant");
    await withTenantContext(tenantId, (tx) => tx.user.update({ where: { id: ownerId }, data: { sessionVersion: { increment: 1 } } }));
    cookieJar.tenant = s1.sessionToken;
    await rejects(() => requireSession("tenant"));
    cookieJar.tenant = s2.sessionToken;
    await rejects(() => requireSession("tenant"));
    // signed out: the rows are gone (or at least no longer usable)
    const left = await prisma.session.count({ where: { sessionToken: { in: [hashSessionToken(s1.sessionToken), hashSessionToken(s2.sessionToken)] } } });
    assert.equal(left, 0, "both revoked sessions are deleted");
    // a session created AFTER the bump (frozen at the new version) is valid
    const s3 = await createSess({ data: { sessionToken: tok(), userId: ownerId, expires: future(), sessionVersionAtCreation: 2 } });
    cookieJar.tenant = s3.sessionToken;
    assert.equal((await requireSession("tenant")).session.user.id, ownerId);
  });

  it("a session with no frozen version is rejected (never trusted)", async () => {
    const s = await createSess({ data: { sessionToken: tok(), userId: ownerId, expires: future(), sessionVersionAtCreation: null } });
    cookieJar.tenant = s.sessionToken;
    await rejects(() => requireSession("tenant"));
  });

  it("an expired session and an unknown token are rejected", async () => {
    const s = await createSess({ data: { sessionToken: tok(), userId: ownerId, expires: new Date(Date.now() - 1000), sessionVersionAtCreation: 2 } });
    cookieJar.tenant = s.sessionToken;
    await rejects(() => requireSession("tenant"));
    cookieJar.tenant = tok();
    await rejects(() => requireSession("tenant"));
    cookieJar.tenant = undefined;
    await rejects(() => requireSession("tenant"));
  });

  it("a deleted user's session is rejected", async () => {
    const u2 = (await withTenantContext(tenantId, (tx) => tx.user.create({ data: { tenantId, roles: ["order_manager"], name: "R12j Gone", email: `gone@${sub}.example.test`, emailVerified: new Date(), sessionVersion: 1 }, select: { id: true } }))).id;
    const s = await mkSession(u2);
    cookieJar.tenant = s.sessionToken;
    assert.equal((await requireSession("tenant")).session.user.id, u2);
    await prisma.session.deleteMany({ where: { userId: u2 } });
    const s2 = await mkSession(u2);
    await withTenantContext(tenantId, (tx) => tx.user.deleteMany({ where: { id: u2 } })).catch(() => 0);
    cookieJar.tenant = s2.sessionToken;
    await rejects(() => requireSession("tenant"));
  });

  it("suspended and deleted tenants are rejected by the guard pipeline (exempt billing path stays open for suspended)", async () => {
    const s = await createSess({ data: { sessionToken: tok(), userId: ownerId, expires: future(), sessionVersionAtCreation: 2 } });
    cookieJar.tenant = s.sessionToken;
    await prisma.tenant.update({ where: { id: tenantId }, data: { status: "suspended" } });
    await rejects(() => guardDashboardRoute(["tenant_owner"], tenantId, undefined, undefined, "GET", "/dashboard/products"), "tenant_suspended");
    await guardDashboardRoute(["tenant_owner"], tenantId, undefined, undefined, "GET", "/dashboard/billing");
    await prisma.tenant.update({ where: { id: tenantId }, data: { status: "active", deletedAt: new Date() } });
    await rejects(() => guardDashboardRoute(["tenant_owner"], tenantId, undefined, undefined, "GET", "/dashboard/products"), "tenant_deleted");
    await prisma.tenant.update({ where: { id: tenantId }, data: { deletedAt: null } });
    await guardDashboardRoute(["tenant_owner"], tenantId);
  });

  it("a session for another tenant host is a tenant mismatch", async () => {
    const s = await createSess({ data: { sessionToken: tok(), userId: ownerId, expires: future(), sessionVersionAtCreation: 2 } });
    cookieJar.tenant = s.sessionToken;
    await rejects(() => guardDashboardRoute(["tenant_owner"], "some-other-tenant-id"), "tenant_mismatch");
  });

  it("impersonation: a flagged platform-admin session passes as a read-only owner; bumping the ADMIN's version revokes it", async () => {
    const imp = await createSess({ data: { sessionToken: tok(), userId: platId, expires: future(), sessionVersionAtCreation: 1, isImpersonation: true, impersonationTenantId: tenantId } });
    cookieJar.tenant = imp.sessionToken;
    const r = await requireSession("tenant");
    assert.equal(r.session.user.isImpersonation, true);
    assert.equal(r.session.user.tenantId, tenantId);
    await withPlatformContext((tx) => tx.user.update({ where: { id: platId }, data: { sessionVersion: { increment: 1 } } }));
    await rejects(() => requireSession("tenant"));
    await withPlatformContext((tx) => tx.user.update({ where: { id: platId }, data: { sessionVersion: 1 } }));
  });

  it("a platform-role session replayed as the tenant cookie (not flagged impersonation) is rejected", async () => {
    const s = await mkSession(platId);
    cookieJar.tenant = s.sessionToken;
    await rejects(() => requireSession("tenant"));
  });

  it("platform config: valid platform session passes with mfaVerified from the session row; a bumped version rejects", async () => {
    const s = await createSess({ data: { sessionToken: tok(), userId: platId, expires: future(), sessionVersionAtCreation: 1, mfaVerifiedAt: new Date() } });
    cookieJar.platform = s.sessionToken;
    const r = await requireSession("platform");
    assert.equal(r.session.user.id, platId);
    assert.equal(r.freshMfaEnabled, true);
    assert.equal(r.mfaVerified, true);
    await withPlatformContext((tx) => tx.user.update({ where: { id: platId }, data: { sessionVersion: { increment: 1 } } }));
    await rejects(() => requireSession("platform"));
  });

  after(async () => {
    await prisma.session.deleteMany({ where: { userId: { in: [ownerId, platId].filter(Boolean) } } }).catch(() => 0);
    if (platId) await withPlatformContext((tx) => tx.user.deleteMany({ where: { id: platId } })).catch(() => 0);
    if (tenantId) await purgeTenant(tenantId).catch((e: Error) => console.log("purge", e.message));
    await prisma.$disconnect();
  });
});
