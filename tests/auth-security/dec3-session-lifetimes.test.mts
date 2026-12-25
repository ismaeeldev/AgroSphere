// DEC-3: session lifetimes (platform 30 min idle / 12 h abs; staff 2 h / 7 d; customer 30 d / 90 d), pure policy + DB-backed session creation.
// Run: npx tsx --env-file=.env.local tests/auth-security/dec3-session-lifetimes.test.mts
import assert from "node:assert/strict";
import fs from "node:fs";
import bcrypt from "bcryptjs";
import {
  CUSTOMER_SESSION_POLICY, PLATFORM_SESSION_POLICY, STAFF_SESSION_POLICY,
  initialSessionTimes, nextSlidingExpiry, slidExpiry, tenantSessionPolicyForRoles,
} from "../../lib/auth/session-policy";

const H = 3600, D = 24 * H;
assert.deepEqual(PLATFORM_SESSION_POLICY, { idleSeconds: 30 * 60, absoluteSeconds: 12 * H });
assert.deepEqual(STAFF_SESSION_POLICY, { idleSeconds: 2 * H, absoluteSeconds: 7 * D });
assert.deepEqual(CUSTOMER_SESSION_POLICY, { idleSeconds: 30 * D, absoluteSeconds: 90 * D });
assert.equal(tenantSessionPolicyForRoles(["customer"]), CUSTOMER_SESSION_POLICY);
assert.equal(tenantSessionPolicyForRoles([]), CUSTOMER_SESSION_POLICY);
assert.equal(tenantSessionPolicyForRoles(["tenant_owner"]), STAFF_SESSION_POLICY);
assert.equal(tenantSessionPolicyForRoles(["customer", "tenant_admin"] as never), STAFF_SESSION_POLICY);

const t0 = new Date("2026-01-01T00:00:00Z");
const init = initialSessionTimes(PLATFORM_SESSION_POLICY, t0);
assert.equal(init.expires.getTime() - t0.getTime(), 30 * 60_000);
assert.equal(init.absoluteExpiresAt.getTime() - t0.getTime(), 12 * H * 1000);

// sliding: activity pushes expiry to now + idle, but never past the absolute ceiling
const row = { expires: init.expires, absoluteExpiresAt: init.absoluteExpiresAt, idleTimeoutSeconds: 1800 };
const t1 = new Date(t0.getTime() + 20 * 60_000);
assert.equal(nextSlidingExpiry(row, 1800, t1)!.getTime() - t1.getTime(), 30 * 60_000, "idle window re-armed");
assert.equal(nextSlidingExpiry(row, 1800, new Date(t0.getTime() + 10_000)), null, "sub-minute extension is not written");
const late = new Date(t0.getTime() + 12 * H * 1000 - 5 * 60_000);
const capped = nextSlidingExpiry({ ...row, expires: new Date(late.getTime() - 1000 * 60 * 10) }, 1800, late)!;
assert.equal(capped.getTime(), init.absoluteExpiresAt.getTime(), "capped at the absolute ceiling");
assert.equal(slidExpiry(PLATFORM_SESSION_POLICY, init.absoluteExpiresAt, new Date(init.absoluteExpiresAt.getTime() + 1)).getTime(), init.absoluteExpiresAt.getTime(), "never extends past absolute");
// legacy row (no idle / absolute) keeps the old 30-day sliding behaviour
const legacy = nextSlidingExpiry({ expires: t0, absoluteExpiresAt: null, idleTimeoutSeconds: null }, 30 * D, new Date(t0.getTime() + D))!;
assert.equal(legacy.getTime() - (t0.getTime() + D), 30 * D * 1000);
console.log("ok pure policy");

// static contracts: the three configs use the policies; impersonation stays untouched and short.
const platformAuth = fs.readFileSync("lib/auth/platform-auth.ts", "utf8");
const tenantAuth = fs.readFileSync("lib/auth/tenant-auth.ts", "utf8");
assert.match(platformAuth, /maxAge: PLATFORM_SESSION_POLICY\.idleSeconds/);
assert.match(tenantAuth, /maxAge: SESSION_MAX_AGE_SECONDS/);
assert.match(tenantAuth, /isImpersonation: false/, "tenant refresh still skips impersonation rows");
assert.match(platformAuth, /row\.isImpersonation\) return null/, "platform refresh skips impersonation rows");
assert.match(fs.readFileSync("app/api/impersonation-handoff/route.ts", "utf8"), /expires/, "impersonation keeps its own expiry");
assert.ok(fs.readFileSync("lib/guards/types.ts", "utf8").includes("PLATFORM_MFA_SESSION_TTL_SECONDS = 24 * 60 * 60"), "24 h MFA freshness rule still present");
console.log("ok static contracts");

// DB: created sessions carry the right idle/absolute columns and expiry
const { createTenant, purgeTenant, installSessionStub } = await import("../helpers/r12i.mts");
installSessionStub();
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { tenantCredentialsLogin } = await import("../../lib/auth/tenant-credentials");
const { hashSessionToken } = await import("../../lib/auth/session-token");
const run = Date.now().toString(36);
const T = await createTenant(`dec3-${run}`, "business", `dec3 ${run}`);
try {
  const mk = (email: string, roles: ("customer" | "tenant_owner")[]) =>
    withTenantContext(T, (tx) => tx.user.create({ data: { tenantId: T, email, name: "x", passwordHash: bcrypt.hashSync("Passw0rd-xyz1", 4), roles, emailVerified: new Date() } }));
  await mk(`staff-${run}@example.test`, ["tenant_owner"]);
  await mk(`cust-${run}@example.test`, ["customer"]);
  for (const [email, policy] of [[`staff-${run}@example.test`, STAFF_SESSION_POLICY], [`cust-${run}@example.test`, CUSTOMER_SESSION_POLICY]] as const) {
    const before = Date.now();
    const r = await tenantCredentialsLogin(email, "Passw0rd-xyz1", T);
    assert.ok(r.ok);
    if (!r.ok) continue;
    const s = await prisma.session.findUniqueOrThrow({ where: { sessionToken: hashSessionToken(r.sessionToken) } });
    assert.equal(s.idleTimeoutSeconds, policy.idleSeconds);
    assert.ok(Math.abs(s.expires.getTime() - (before + policy.idleSeconds * 1000)) < 10_000, "expires = now + idle");
    assert.ok(s.absoluteExpiresAt && Math.abs(s.absoluteExpiresAt.getTime() - (before + policy.absoluteSeconds * 1000)) < 10_000, "absolute stamped");
  }
  console.log("ok DB session creation per role");
  console.log("all passed");
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
  process.exit(process.exitCode ?? 0);
}
