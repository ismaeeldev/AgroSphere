// Real Neon (tag m3hash): SECURITY-REVIEW M-3, session tokens are stored as HMAC-SHA-256 and looked up by hash.
// Run: npx tsx --env-file=.env.local tests/auth-security/session-token-hash-db.test.mts
// Note on timing: the database lookup is an equality match on a unique index of an HMAC output the client cannot steer, so no
// constant-time comparison is needed (there is no in-process string compare of secrets).
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { hashSessionToken } from "../../lib/auth/session-token";

const sub = `m3h${Date.now().toString(36)}`;
const raw = () => randomBytes(32).toString("hex");
const future = () => new Date(Date.now() + 3600_000);

describe("session token hashing (M-3) on real Neon", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const { loadSessionContext } = await import("../../lib/auth/session-context");
  const { adapter } = await import("../../lib/auth/tenant-auth");
  const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
  const tenants: string[] = [];
  const users: string[] = [];
  const mkUser = async (tenantId: string, n: string) => {
    const id = (await withTenantContext(tenantId, (tx) => tx.user.create({ data: { tenantId, roles: ["tenant_owner"], name: `M3 ${n}`, email: `${n}@${sub}.example.test`, emailVerified: new Date(), sessionVersion: 1 }, select: { id: true } }))).id;
    users.push(id);
    return id;
  };
  let tA = "", tB = "", uA = "", uB = "";
  before(async () => {
    tA = await createTenant(`${sub}a`, "standard", "M3 A");
    tB = await createTenant(`${sub}b`, "standard", "M3 B");
    tenants.push(tA, tB);
    uA = await mkUser(tA, "a");
    uB = await mkUser(tB, "b");
  });
  after(async () => {
    await prisma.session.deleteMany({ where: { userId: { in: users } } });
    for (const t of tenants) await purgeTenant(t);
    await prisma.$disconnect();
  });

  it("hash is deterministic, keyed, 64 hex and never equals the raw token", () => {
    const r = raw();
    assert.equal(hashSessionToken(r), hashSessionToken(r));
    assert.match(hashSessionToken(r), /^[0-9a-f]{64}$/);
    assert.notEqual(hashSessionToken(r), r);
    const old = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "another-secret-for-test";
    try { assert.notEqual(hashSessionToken(r), (() => { delete process.env.AUTH_SECRET; return hashSessionToken(r); })()); } finally { if (old === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = old; }
  });

  it("a legacy row holding the PLAIN token no longer authenticates", async () => {
    const t = raw();
    await prisma.session.create({ data: { sessionToken: t, userId: uA, expires: future(), sessionVersionAtCreation: 1 } });
    assert.equal(await loadSessionContext(t), null);
    assert.equal(await adapter.getSessionAndUser!(t), null);
  });

  it("adapter.createSession stores only the hash and the raw cookie token resolves", async () => {
    const t = raw();
    await adapter.createSession!({ sessionToken: t, userId: uA, expires: future() });
    assert.equal(await prisma.session.count({ where: { sessionToken: t } }), 0, "raw token must not be stored");
    assert.equal(await prisma.session.count({ where: { sessionToken: hashSessionToken(t) } }), 1);
    await prisma.session.update({ where: { sessionToken: hashSessionToken(t) }, data: { sessionVersionAtCreation: 1 } });
    const ctx = await loadSessionContext(t);
    assert.equal(ctx?.user_id, uA);
    assert.equal(ctx?.tenant_id, tA);
    // the stored hash itself is not a usable cookie value
    assert.equal(await loadSessionContext(hashSessionToken(t)), null);
    const viaAdapter = await adapter.getSessionAndUser!(t);
    assert.equal((viaAdapter?.session as { userId?: string } | undefined)?.userId, uA);
  });

  it("two tenants stay isolated", async () => {
    const ta = raw(), tb = raw();
    await adapter.createSession!({ sessionToken: ta, userId: uA, expires: future() });
    await adapter.createSession!({ sessionToken: tb, userId: uB, expires: future() });
    assert.equal((await loadSessionContext(ta))?.tenant_id, tA);
    assert.equal((await loadSessionContext(tb))?.tenant_id, tB);
    assert.equal((await loadSessionContext(ta))?.user_id, uA);
    assert.equal((await loadSessionContext(tb))?.user_id, uB);
  });

  it("replay after logout (adapter.deleteSession) fails", async () => {
    const t = raw();
    await adapter.createSession!({ sessionToken: t, userId: uB, expires: future() });
    assert.ok(await loadSessionContext(t));
    await adapter.deleteSession!(t);
    assert.equal(await loadSessionContext(t), null);
    assert.equal(await adapter.getSessionAndUser!(t), null);
  });

  it("definer hardening (M-2/L-1) on the live DB: app_user still calls the lookups, PUBLIC cannot, search_path pinned", async () => {
    // password-reset and staff-invite flows resolve tokens through these functions as app_user (the connection role of this prisma client)
    assert.deepEqual(await prisma.$queryRaw`SELECT * FROM lookup_reset_token(${"0".repeat(64)})`, []);
    assert.deepEqual(await prisma.$queryRaw`SELECT * FROM lookup_staff_invite(${"0".repeat(64)})`, []);
    assert.deepEqual(await prisma.$queryRaw`SELECT * FROM get_user_tenant_context(${"no-such-user"})`, []);
    const rows = await prisma.$queryRaw<{ proname: string; pub: boolean; app: boolean; cfg: string | null }[]>`
      SELECT p.proname::text AS proname, has_function_privilege('public', p.oid, 'EXECUTE') AS pub, has_function_privilege('app_user', p.oid, 'EXECUTE') AS app, p.proconfig::text AS cfg
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prosecdef`;
    assert.ok(rows.length >= 12);
    for (const r of rows) assert.match(r.cfg ?? "", /search_path=public, pg_temp/, `${r.proname} search_path`);
    for (const n of ["get_user_tenant_context", "lookup_reset_token", "lookup_staff_invite", "get_session_context"]) {
      const r = rows.find((x) => x.proname === n)!;
      assert.equal(r.pub, false, `${n}: PUBLIC must not have EXECUTE`);
      assert.equal(r.app, true, `${n}: app_user must have EXECUTE`);
    }
  });

  it("sliding refresh updates the hashed row", async () => {
    const t = raw();
    await adapter.createSession!({ sessionToken: t, userId: uA, expires: future() });
    const later = new Date(Date.now() + 7200_000);
    await adapter.updateSession!({ sessionToken: t, expires: later });
    const row = await prisma.session.findUnique({ where: { sessionToken: hashSessionToken(t) }, select: { expires: true } });
    assert.equal(row?.expires.getTime(), later.getTime());
  });
});
