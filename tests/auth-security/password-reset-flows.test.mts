// Real Neon (tag fp1): forgot/reset password for dashboard staff, storefront customers and platform users.
// Run: npx tsx --env-file=.env.local tests/auth-security/password-reset-flows.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import bcrypt from "bcryptjs";

const sub = `fp1${Date.now().toString(36)}`;
const OLD = "Old-Passw0rd-fp1!";
const NEW = "Brand-New-Pass-77!";

describe("password reset flows (fp1)", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext, withPlatformContext } = await import("../../lib/auth-db");
  const { hashToken, confirmPasswordReset } = await import("../../lib/password-reset");
  const { processTenantResetRequest, processPlatformResetRequest, afterPasswordReset, tenantOrigin, platformOrigin } = await import("../../lib/password-reset-service");
  const { buildResetEmail, buildPasswordChangedEmail } = await import("../../lib/password-reset-email");
  const { checkNewPasswordPolicy } = await import("../../lib/password-policy");
  const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");

  let tA = "", tB = "";
  const platformEmail = `platform@${sub}.example.test`;
  const staffEmail = `staff@${sub}.example.test`;
  const custEmail = `cust@${sub}.example.test`;
  const ids: Record<string, string> = {};
  const outbox: { to: string; subject: string; html: string; text: string }[] = [];
  const send = async (m: { to: string; subject: string; html: string; text: string }) => void outbox.push(m);
  const tokenOf = (m: { text: string }) => /token=([0-9a-f]{64})/.exec(m.text)![1];
  const tenantOf = (id: string) => ({ tenantId: id, subdomain: id === tA ? `${sub}a` : `${sub}b`, status: "active", isDeleted: false });

  const mk = async (tenantId: string | null, roles: string[], email: string, extra: object = {}) => {
    const data = { tenantId, roles: roles as never, name: "FP1 User", email, passwordHash: await bcrypt.hash(OLD, 10), emailVerified: new Date(), sessionVersion: 1, ...extra };
    const run = (tx: any) => tx.user.create({ data, select: { id: true } });
    return (tenantId ? await withTenantContext(tenantId, run) : await withPlatformContext(run)).id as string;
  };

  // User / PasswordResetToken sit behind RLS: every direct read or write needs the right context.
  const ctx = <T,>(tenantId: string | null, fn: (tx: any) => Promise<T>): Promise<T> => (tenantId ? withTenantContext(tenantId, fn) : withPlatformContext(fn));

  before(async () => {
    tA = await createTenant(`${sub}a`, "standard", "FP1 A");
    tB = await createTenant(`${sub}b`, "standard", "FP1 B");
    ids.staffA = await mk(tA, ["tenant_owner"], staffEmail, { mfaEnabled: true, mfaSecret: "enc-secret-placeholder" });
    ids.custA = await mk(tA, ["customer"], custEmail);
    ids.staffB = await mk(tB, ["tenant_owner"], staffEmail); // same email, another tenant
    ids.removedA = await mk(tA, [], `gone@${sub}.example.test`);
    ids.plat = await mk(null, ["platform_owner"], platformEmail, { mfaEnabled: true, mfaSecret: "enc-secret-placeholder" });
    ids.notPlat = await mk(null, ["customer"], `odd@${sub}.example.test`); // tenantId null but no platform role
  });
  after(async () => {
    for (const t of [tA, tB]) if (t) await purgeTenant(t).catch(() => 0);
    await prisma
      .$transaction([
        prisma.$executeRaw`SELECT set_config('app.audit_retention', 'on', true)`,
        prisma.$executeRaw`DELETE FROM "AuditLog" WHERE "actorUserId" IN (SELECT id FROM "User" WHERE "tenantId" IS NULL AND email LIKE ${"%" + sub + "%"})`,
      ])
      .catch(() => 0);
    await withPlatformContext((tx) => tx.user.deleteMany({ where: { tenantId: null, email: { contains: sub } } })).catch(() => 0);
    await prisma.tenant.deleteMany({ where: { id: { in: [tA, tB] } } }).catch(() => 0);
    await prisma.$disconnect();
  });

  it("policy: common, email-as-password and repeated passwords are refused", () => {
    assert.equal(checkNewPasswordPolicy("Password123").ok, false);
    assert.equal(checkNewPasswordPolicy("aaaaaaaaaaaa").ok, false);
    assert.equal(checkNewPasswordPolicy("a@b.co", "a@b.co").ok, false);
    assert.equal(checkNewPasswordPolicy(NEW, "a@b.co").ok, true);
  });

  it("emails: HTML + text, token only in the link, never the subject; copy per audience", () => {
    const url = `https://x.example.com/reset-password?token=${"a".repeat(64)}`;
    for (const a of ["staff", "customer", "platform"] as const) {
      const m = buildResetEmail(a, url);
      assert.ok(!m.subject.includes("aaaa"));
      assert.ok(m.html.includes(url) && m.text.includes(url) && m.text.includes("60 minutes"));
    }
    assert.match(buildResetEmail("staff", url).subject, /dashboard/i);
    assert.match(buildResetEmail("platform", url).text, /authenticator/i);
    assert.ok(!/dashboard|platform/i.test(buildResetEmail("customer", url).subject));
    assert.ok(buildPasswordChangedEmail("staff", "https://x/dashboard/login").text.includes("changed"));
  });

  it("link host comes from config only: http on localhost, https on real domains, platform on the admin host", () => {
    const keep = { r: process.env.ROOT_DOMAIN, p: process.env.PLATFORM_HOST };
    process.env.ROOT_DOMAIN = "localhost:3300";
    delete process.env.PLATFORM_HOST;
    assert.equal(tenantOrigin("demo"), "http://demo.localhost:3300");
    assert.equal(platformOrigin(), "http://admin.localhost:3300");
    process.env.ROOT_DOMAIN = "agrosphere.com";
    assert.equal(tenantOrigin("demo"), "https://demo.agrosphere.com");
    assert.equal(platformOrigin(), "https://admin.agrosphere.com");
    if (keep.r === undefined) delete process.env.ROOT_DOMAIN;
    else process.env.ROOT_DOMAIN = keep.r;
    if (keep.p !== undefined) process.env.PLATFORM_HOST = keep.p;
  });

  it("tenant request: staff gets a staff mail, token is hashed + 60 min, older link dies, audit has no token", async () => {
    outbox.length = 0;
    const r1 = await processTenantResetRequest(staffEmail, tenantOf(tA), send);
    assert.equal(r1.sent, true);
    const raw1 = tokenOf(outbox[0]);
    assert.match(outbox[0].subject, /dashboard/i);
    assert.ok(outbox[0].text.includes("/reset-password?token="));
    const row = await prisma.$queryRaw<{ token: string }[]>`SELECT * FROM lookup_reset_token(${hashToken(raw1)})`;
    assert.equal(row.length, 1);
    const stored = await ctx(tA, (tx) => tx.passwordResetToken.findMany({ where: { userId: ids.staffA, usedAt: null, expiresAt: { gt: new Date() } } }));
    assert.ok(stored.every((t) => t.token !== raw1 && t.token.length === 64));
    const ttl = stored[0].expiresAt.getTime() - Date.now();
    assert.ok(ttl > 55 * 60_000 && ttl <= 60 * 60_000, `ttl ${ttl}`);
    await processTenantResetRequest(staffEmail, tenantOf(tA), send); // second request
    const raw2 = tokenOf(outbox[1]);
    assert.notEqual(raw1, raw2);
    assert.equal((await confirmPasswordReset(raw1, NEW, { kind: "tenant", tenantId: tA })).ok, false, "older link must be dead");
    const audit = await withTenantContext(tA, (tx) => tx.auditLog.findMany({ where: { action: "password_reset_requested", targetId: ids.staffA } }));
    assert.ok(audit.length >= 2 && !JSON.stringify(audit).includes(raw2));
  });

  it("tenant request: customers get customer copy; unknown, removed staff, other-tenant and suspended store issue nothing", async () => {
    outbox.length = 0;
    assert.equal((await processTenantResetRequest(custEmail, tenantOf(tA), send)).sent, true);
    assert.ok(!/dashboard/i.test(outbox[0].subject));
    assert.equal((await processTenantResetRequest(`nobody@${sub}.example.test`, tenantOf(tA), send)).sent, false);
    assert.equal((await processTenantResetRequest(`gone@${sub}.example.test`, tenantOf(tA), send)).sent, false);
    assert.equal((await processTenantResetRequest(custEmail, tenantOf(tB), send)).sent, false, "customer of A cannot be reset through B");
    assert.equal((await processTenantResetRequest(platformEmail, tenantOf(tA), send)).sent, false, "platform user cannot be reset via a tenant host");
    assert.equal((await processTenantResetRequest(staffEmail, { ...tenantOf(tA), status: "suspended" }, send)).sent, false);
    assert.equal((await processTenantResetRequest(staffEmail, { ...tenantOf(tA), isDeleted: true }, send)).sent, false);
    assert.equal(outbox.length, 1);
  });

  it("same email on two tenants: each tenant's link only works on its own host", async () => {
    outbox.length = 0;
    await processTenantResetRequest(staffEmail, tenantOf(tB), send);
    const rawB = tokenOf(outbox[0]);
    assert.equal((await confirmPasswordReset(rawB, NEW, { kind: "tenant", tenantId: tA })).ok, false);
    assert.equal((await confirmPasswordReset(rawB, NEW + "xx", { kind: "platform" })).ok, false);
    assert.equal(await ctx(tB, (tx) => tx.passwordResetToken.count({ where: { userId: ids.staffB, usedAt: null } })), 1, "wrong-host attempts must not consume the link");
  });

  it("platform request: case-insensitive, platform role only, link on the admin host, audited without the token", async () => {
    outbox.length = 0;
    assert.equal((await processPlatformResetRequest(platformEmail.toUpperCase(), send)).sent, true);
    assert.equal((await processPlatformResetRequest(staffEmail, send)).sent, false, "tenant user is not a platform account");
    assert.equal((await processPlatformResetRequest(`odd@${sub}.example.test`, send)).sent, false, "null-tenant user without a platform role");
    assert.ok(outbox[0].text.includes(`${platformOrigin()}/super-admin/reset-password?token=`));
    const rawP = tokenOf(outbox[0]);
    assert.equal((await confirmPasswordReset(rawP, NEW + "zz", { kind: "tenant", tenantId: tA })).ok, false, "platform token refused on a tenant host");
    const aud = await withPlatformContext((tx) => tx.auditLog.findMany({ where: { action: "password_reset_requested", targetId: ids.plat } }));
    assert.equal(aud.length, 1);
    assert.ok(!JSON.stringify(aud).includes(rawP));
  });

  it("confirm (tenant staff): policy, same-password keeps the link, success revokes sessions, keeps MFA, single use", async () => {
    outbox.length = 0;
    await processTenantResetRequest(staffEmail, tenantOf(tA), send);
    const raw = tokenOf(outbox[0]);
    await prisma.session.create({ data: { sessionToken: randomBytes(16).toString("hex"), userId: ids.staffA, expires: new Date(Date.now() + 3600_000), sessionVersionAtCreation: 1 } });
    const scope = { kind: "tenant", tenantId: tA } as const;
    const weak = await confirmPasswordReset(raw, "Password123", scope);
    assert.deepEqual([weak.ok, !weak.ok && weak.reason], [false, "weak_password"]);
    const same = await confirmPasswordReset(raw, OLD, scope);
    assert.deepEqual([same.ok, !same.ok && same.reason], [false, "same_password"]);
    const prev = await ctx(tA, (tx) => tx.user.findUnique({ where: { id: ids.staffA }, select: { sessionVersion: true } }));
    const ok = await confirmPasswordReset(raw, NEW, scope);
    assert.equal(ok.ok, true, "link still usable after refused attempts");
    const user = await ctx(tA, (tx) => tx.user.findUnique({ where: { id: ids.staffA } }));
    assert.equal(user!.sessionVersion, prev!.sessionVersion + 1);
    assert.ok(await bcrypt.compare(NEW, user!.passwordHash!));
    assert.ok(!(await bcrypt.compare(OLD, user!.passwordHash!)));
    assert.match(user!.passwordHash!, /^\$2[aby]\$10\$/, "same bcrypt cost as signup");
    assert.equal(user!.mfaEnabled, true);
    assert.equal(user!.mfaSecret, "enc-secret-placeholder", "reset never touches MFA");
    assert.equal(await prisma.session.count({ where: { userId: ids.staffA } }), 0);
    const again = await confirmPasswordReset(raw, NEW + "!2", scope);
    assert.deepEqual([again.ok, !again.ok && again.reason], [false, "used"]);
    const aud = await withTenantContext(tA, (tx) => tx.auditLog.findMany({ where: { action: "password_reset_completed", targetId: ids.staffA } }));
    assert.equal(aud.length, 1);
    assert.ok(!JSON.stringify(aud).includes(raw));
    outbox.length = 0;
    if (ok.ok) await afterPasswordReset(ok, { subdomain: `${sub}a`, ip: "unit" }, send);
    assert.equal(outbox.length, 1);
    assert.equal(outbox[0].to, staffEmail);
    assert.match(outbox[0].subject, /changed/i);
  });

  it("confirm: expired link reports expired; unknown token reports invalid; concurrent double submit has one winner", async () => {
    outbox.length = 0;
    await processTenantResetRequest(custEmail, tenantOf(tA), send);
    const raw = tokenOf(outbox[0]);
    await ctx(tA, (tx) => tx.passwordResetToken.updateMany({ where: { token: hashToken(raw) }, data: { expiresAt: new Date(Date.now() - 1000) } }));
    const exp = await confirmPasswordReset(raw, NEW, { kind: "tenant", tenantId: tA });
    assert.deepEqual([exp.ok, !exp.ok && exp.reason], [false, "expired"]);
    const inv = await confirmPasswordReset("f".repeat(64), NEW, { kind: "tenant", tenantId: tA });
    assert.deepEqual([inv.ok, !inv.ok && inv.reason], [false, "invalid"]);
    await processTenantResetRequest(custEmail, tenantOf(tA), send);
    const raw2 = tokenOf(outbox[1]);
    const results = await Promise.all([1, 2, 3, 4].map((i) => confirmPasswordReset(raw2, NEW + i, { kind: "tenant", tenantId: tA })));
    assert.equal(results.filter((r) => r.ok).length, 1);
  });

  it("confirm (platform): works, TOTP stays enrolled, sessions deleted, platform audit row", async () => {
    outbox.length = 0;
    await processPlatformResetRequest(platformEmail, send);
    const raw = tokenOf(outbox[0]);
    await prisma.session.create({ data: { sessionToken: randomBytes(16).toString("hex"), userId: ids.plat, expires: new Date(Date.now() + 3600_000), sessionVersionAtCreation: 1 } });
    const ok = await confirmPasswordReset(raw, "Platform-New-Pass-77!", { kind: "platform" });
    assert.equal(ok.ok, true);
    const u = await ctx(null, (tx) => tx.user.findUnique({ where: { id: ids.plat } }));
    assert.equal(u!.mfaEnabled, true);
    assert.equal(u!.mfaSecret, "enc-secret-placeholder");
    assert.equal(u!.sessionVersion, 2);
    assert.equal(await prisma.session.count({ where: { userId: ids.plat } }), 0);
    const aud = await withPlatformContext((tx) => tx.auditLog.findMany({ where: { action: "password_reset_completed", targetId: ids.plat } }));
    assert.equal(aud.length, 1);
    assert.equal(aud[0].tenantId, null);
  });

  it("request routes answer before any lookup (after()), and never build links from request headers", () => {
    for (const f of ["app/api/auth/reset-password/request/route.ts", "app/api/platform-auth/reset-password/request/route.ts"]) {
      const src = readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
      assert.ok(!/await\s+create(Tenant|Platform)ResetToken/.test(src), `${f} must not look the account up before responding`);
      assert.match(src, /after\(/);
      assert.ok(!/headers\.get\("(x-forwarded-host|host|origin|referer)"\)/i.test(src));
    }
  });
});
