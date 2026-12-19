// SRS 2.2.2a lifecycle, real routes + real Neon: reason gate, step-up gate, atomic launch (ImpersonationSession + Session + audit), 30-minute
// non-renewable expiry, hashed token, single-use handoff bound to the tenant host, end / stop, relaunch closes the previous one, hard-deleted
// tenant refused, removal of the admin kills the impersonation, expired tokens are dead, a tenant-B host rejects a tenant-A impersonation.
// Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-a-impersonation-lifecycle-db.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { installCookieJar, jar, createPlatformUser, mkSession, callPlatform, cleanupPlatformUsers } from "../helpers/superadmin-a.mts";

installCookieJar();

describe("impersonation lifecycle", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withPlatformContext } = await import("../../lib/auth-db");
  const { hashSessionToken } = await import("../../lib/auth/session-token");
  const { issueStepUpToken } = await import("../../lib/guards/require-recent-mfa");
  const { createTenant } = await import("../helpers/r12i.mts");
  const { requireSession } = await import("../../lib/guards/require-session");
  const { guardDashboardRoute } = await import("../../lib/guards");
  const { removeStaff } = await import("../../lib/platform-settings/staff");
  const launch = await import("../../app/api/super-admin/tenants/[id]/impersonate/route");
  const handoff = await import("../../app/api/impersonation-handoff/route");
  const end = await import("../../app/api/impersonation-end/route");

  const sub = `saaim${Date.now().toString(36)}`;
  const subB = `saaib${Date.now().toString(36)}`;
  let tenantId = "";
  let tenantB = "";
  let owner: { id: string };
  let adminSess: Awaited<ReturnType<typeof mkSession>>;

  const proofCookie = (raw: string, userId: string) => `agrosphere.platform-session-token=${raw}; agrosphere.platform-mfa-stepup=${encodeURIComponent(issueStepUpToken(userId, hashSessionToken(raw)))}`;
  const doLaunch = (body: unknown, withProof = true, tid = tenantId) =>
    callPlatform(launch, "POST", "/x", { cookie: adminSess.raw, body, params: { id: tid }, headers: withProof ? { cookie: proofCookie(adminSess.raw, owner.id) } : {} });
  const tokenFrom = (url: string) => new URL(url).searchParams.get("token")!;
  const tenantReq = (path: string, token?: string, host = `${sub}.localhost:3000`, method = "GET") =>
    new NextRequest(`http://${host}${path}`, { method, headers: { host, origin: `http://${host}`, ...(token ? { cookie: `agrosphere.tenant-session-token=${token}` } : {}), "x-tenant-subdomain": host.split(".")[0] } });

  before(async () => {
    tenantId = await createTenant(sub, "business", "SA-A impersonation lifecycle");
    tenantB = await createTenant(subB, "startup", "SA-A impersonation other tenant");
    const { generateSecret } = await import("otplib");
    owner = await createPlatformUser(["platform_owner"], { mfaSecretPlain: generateSecret() });
    adminSess = await mkSession(owner.id, { mfaVerifiedAt: new Date() });
    jar.platform = adminSess.raw;
  });
  after(async () => {
    await withPlatformContext(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.audit_retention', 'on', true)`;
      await tx.auditLog.deleteMany({ where: { targetId: { in: [tenantId, tenantB] } } });
    }).catch(() => 0);
    await cleanupPlatformUsers();
    // these tenants never own data (only impersonation rows): a direct delete is enough and avoids the slow generic purge
    await withPlatformContext((tx) => tx.impersonationSession.deleteMany({ where: { tenantId: { in: [tenantId, tenantB] } } })).catch(() => 0);
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, tenantB] } } }).catch((e: Error) => console.log("tenant cleanup", e.message));
    await prisma.$disconnect();
  });

  it("needs a step-up proof and a 10-2000 character reason", async () => {
    const noProof = await doLaunch({ reason: "investigating a billing dispute" }, false);
    assert.equal(noProof.status, 403);
    assert.equal(noProof.json.error, "mfa_step_up_required");
    for (const reason of ["", "short", "x".repeat(2001), 123, null, undefined]) {
      const r = await doLaunch({ reason });
      assert.equal(r.status, 400, String(reason));
      assert.equal(r.json.error, "invalid_reason");
    }
    assert.equal(await prisma.session.count({ where: { userId: owner.id, isImpersonation: true } }), 0, "nothing created by refused launches");
    assert.equal((await doLaunch({ reason: "investigating a billing dispute" }, true, "no-such-tenant")).status, 404);
  });

  let token = "";
  it("launch is atomic: ImpersonationSession + hashed 30-minute Session + audit row, all agreeing", async () => {
    const before = Date.now();
    const r = await doLaunch({ reason: "investigating a billing dispute" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    token = tokenFrom(String(r.json.redirectTo));
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.ok(String(r.json.redirectTo).startsWith(`http://${sub}.localhost:3000/api/impersonation-handoff?token=`));
    const sess = await prisma.session.findUnique({ where: { sessionToken: hashSessionToken(token) } });
    assert.ok(sess, "row stored under the HMAC of the token");
    assert.equal(await prisma.session.count({ where: { sessionToken: token } }), 0, "raw token is never stored");
    assert.equal(sess.isImpersonation, true);
    assert.equal(sess.userId, owner.id);
    assert.equal(sess.impersonationTenantId, tenantId);
    const ttl = sess.expires.getTime() - before;
    assert.ok(ttl > 29 * 60_000 && ttl <= 30 * 60_000 + 5_000, `30 minute cap, got ${ttl / 60000} min`);
    const imp = await withPlatformContext((tx) => tx.impersonationSession.findUnique({ where: { id: sess.impersonationSessionId! } }));
    assert.equal(imp?.adminUserId, owner.id);
    assert.equal(imp?.tenantId, tenantId);
    assert.equal(imp?.reason, "investigating a billing dispute");
    assert.equal(imp?.endedAt, null);
    assert.equal(imp?.expiresAt.toISOString(), sess.expires.toISOString());
    const audit = await withPlatformContext((tx) => tx.auditLog.findMany({ where: { action: "impersonation_launch", actorUserId: owner.id, targetId: tenantId } }));
    assert.equal(audit.length, 1);
    assert.equal((audit[0].metadata as { impersonationSessionId?: string }).impersonationSessionId, imp?.id);
    assert.equal(await withPlatformContext((tx) => tx.auditLog.count({ where: { action: "impersonation_launch", actorUserId: owner.id } })), 1);
  });

  it("handoff is bound to the tenant host and single-use; the cookie is host-only httpOnly", async () => {
    const wrongHost = await handoff.GET(tenantReq(`/api/impersonation-handoff?token=${token}`, undefined, `${subB}.localhost:3000`), { params: Promise.resolve({}) } as never);
    assert.match(wrongHost.headers.get("location") ?? "", /\/dashboard\/login$/, "another tenant's host does not accept it");
    assert.equal(wrongHost.headers.get("set-cookie"), null);
    const root = await handoff.GET(tenantReq(`/api/impersonation-handoff?token=${token}`, undefined, "localhost:3000"), { params: Promise.resolve({}) } as never);
    assert.match(root.headers.get("location") ?? "", /\/dashboard\/login$/);
    const forged = await handoff.GET(tenantReq(`/api/impersonation-handoff?token=${"0".repeat(64)}`), { params: Promise.resolve({}) } as never);
    assert.match(forged.headers.get("location") ?? "", /\/dashboard\/login$/);
    const ok = await handoff.GET(tenantReq(`/api/impersonation-handoff?token=${token}`), { params: Promise.resolve({}) } as never);
    assert.match(ok.headers.get("location") ?? "", /\/dashboard$/);
    const sc = ok.headers.get("set-cookie") ?? "";
    assert.match(sc, /agrosphere\.tenant-session-token=/);
    assert.match(sc, /HttpOnly/i);
    assert.doesNotMatch(sc, /Domain=/i);
    assert.equal(ok.headers.get("referrer-policy"), "no-referrer");
    assert.match(ok.headers.get("cache-control") ?? "", /no-store/);
    const replay = await handoff.GET(tenantReq(`/api/impersonation-handoff?token=${token}`), { params: Promise.resolve({}) } as never);
    assert.match(replay.headers.get("location") ?? "", /\/dashboard\/login$/, "second use of the same URL is refused");
  });

  it("the impersonation token authenticates as an impersonation (read-only flag) on its own tenant only, never as a platform session", async () => {
    jar.tenant = token;
    jar.host = `${sub}.localhost:3000`;
    const { session } = await requireSession("tenant");
    assert.equal(session.user.isImpersonation, true);
    assert.equal(session.user.tenantId, tenantId);
    await guardDashboardRoute(["tenant_owner"], tenantId); // GET passes
    await assert.rejects(() => guardDashboardRoute(["tenant_owner"], tenantId, undefined, undefined, "POST"), (e: { type?: string }) => e?.type === "read_only_impersonation");
    await assert.rejects(() => guardDashboardRoute(["tenant_owner"], tenantB), (e: { type?: string }) => e?.type === "tenant_mismatch", "tenant A impersonation is no use on tenant B");
    // SA-A-17: the mismatch deletes ONLY the offending impersonation session, never the admin's platform session
    assert.equal(await prisma.session.count({ where: { sessionToken: hashSessionToken(token) } }), 0, "offending session removed");
    assert.equal(await prisma.session.count({ where: { id: adminSess.id } }), 1, "admin platform session survives");
    jar.platform = token;
    await assert.rejects(() => requireSession("platform"), (e: { type?: string }) => e?.type === "unauthenticated");
    jar.platform = adminSess.raw;
  });

  let second = "";
  it("stop works from the tenant host, is audited, and a second stop is refused; relaunch closes any still-open impersonation", async () => {
    // re-establish (the mismatch step above removed the first row)
    const adminAgain = await mkSession(owner.id, { mfaVerifiedAt: new Date() });
    adminSess = adminAgain;
    jar.platform = adminAgain.raw;
    const a = await doLaunch({ reason: "first window for support case" });
    assert.equal(a.status, 200, JSON.stringify(a.json));
    const t1 = tokenFrom(String(a.json.redirectTo));
    const b = await doLaunch({ reason: "second window for support case" });
    assert.equal(b.status, 200);
    second = tokenFrom(String(b.json.redirectTo));
    assert.equal(await prisma.session.count({ where: { sessionToken: hashSessionToken(t1) } }), 0, "previous impersonation token is dead");
    assert.equal(await prisma.session.count({ where: { sessionToken: hashSessionToken(second) } }), 1);
    const open = await withPlatformContext((tx) => tx.impersonationSession.findMany({ where: { adminUserId: owner.id, endedAt: null } }));
    assert.equal(open.length, 1, "exactly one live impersonation per admin");

    jar.tenant = second;
    jar.host = `${sub}.localhost:3000`;
    const stop = await end.POST(tenantReq("/api/impersonation-end", second, `${sub}.localhost:3000`, "POST") as never, { params: Promise.resolve({}) } as never);
    assert.equal(stop.status, 200);
    assert.equal(await prisma.session.count({ where: { sessionToken: hashSessionToken(second) } }), 0);
    const ended = await withPlatformContext((tx) => tx.impersonationSession.findMany({ where: { adminUserId: owner.id, endedAt: null } }));
    assert.equal(ended.length, 0);
    assert.equal(await withPlatformContext((tx) => tx.auditLog.count({ where: { action: "impersonation_end", actorUserId: owner.id } })), 1);
    await assert.rejects(() => requireSession("tenant"), (e: { type?: string }) => e?.type === "unauthenticated");
    const again = await end.POST(tenantReq("/api/impersonation-end", second, `${sub}.localhost:3000`, "POST") as never, { params: Promise.resolve({}) } as never);
    assert.equal(again.status, 403);
    // an ordinary (non-impersonation) caller cannot use the stop endpoint either
    jar.tenant = undefined;
    const anon = await end.POST(tenantReq("/api/impersonation-end", undefined, `${sub}.localhost:3000`, "POST") as never, { params: Promise.resolve({}) } as never);
    assert.equal(anon.status, 403);
  });

  it("an expired impersonation token is dead, even if the row still exists", async () => {
    const imp = await withPlatformContext((tx) => tx.impersonationSession.create({ data: { adminUserId: owner.id, tenantId, reason: "expired window test", startedAt: new Date(Date.now() - 3600_000), expiresAt: new Date(Date.now() - 1800_000) } }));
    const s = await mkSession(owner.id, { isImpersonation: true, impersonationSessionId: imp.id, impersonationTenantId: tenantId, expires: new Date(Date.now() - 1000) });
    jar.tenant = s.raw;
    await assert.rejects(() => requireSession("tenant"), (e: { type?: string }) => e?.type === "unauthenticated");
    const h = await handoff.GET(tenantReq(`/api/impersonation-handoff?token=${s.raw}`), { params: Promise.resolve({}) } as never);
    assert.match(h.headers.get("location") ?? "", /\/dashboard\/login$/);
    jar.tenant = undefined;
  });

  it("a hard-deleted tenant cannot be impersonated", async () => {
    await prisma.tenant.update({ where: { id: tenantB }, data: { hardDeletedAt: new Date() } });
    jar.platform = adminSess.raw;
    const r = await doLaunch({ reason: "should be refused entirely" }, true, tenantB);
    assert.equal(r.status, 404);
    assert.equal(await prisma.session.count({ where: { userId: owner.id, isImpersonation: true, impersonationTenantId: tenantB } }), 0);
  });

  it("removing the admin kills their live impersonation immediately (SRS 2.1.3 / 2.2.2a edge case a)", async () => {
    const staff = await createPlatformUser(["platform_staff"]);
    const imp = await withPlatformContext((tx) => tx.impersonationSession.create({ data: { adminUserId: staff.id, tenantId, reason: "staff removal test", expiresAt: new Date(Date.now() + 1_800_000) } }));
    const s = await mkSession(staff.id, { isImpersonation: true, impersonationSessionId: imp.id, impersonationTenantId: tenantId, expires: new Date(Date.now() + 1_800_000) });
    jar.tenant = s.raw;
    jar.host = `${sub}.localhost:3000`;
    assert.equal((await requireSession("tenant")).session.user.isImpersonation, true);
    const res = await removeStaff(staff.id, { id: owner.id, name: "SA-A owner" });
    assert.equal(res.kind, "ok");
    assert.ok(res.kind === "ok" && res.impersonationsEnded === 1 && res.sessionsTerminated >= 1);
    await assert.rejects(() => requireSession("tenant"), (e: { type?: string }) => e?.type === "unauthenticated");
    const row = await withPlatformContext((tx) => tx.impersonationSession.findUnique({ where: { id: imp.id } }));
    assert.ok(row?.endedAt);
    jar.tenant = undefined;
  });
});
