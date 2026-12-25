// B-008..: customer signup pre-hijack + email-change needing the current password.
// Run: npx tsx --env-file=.env.local tests/audit/audit-b-customer-prehijack-db.test.mts
import assert from "node:assert/strict";
import fs from "node:fs";
import bcrypt from "bcryptjs";
import { createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
const run = Date.now().toString(36);
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { createTenantSession } = await import("../../lib/auth/tenant-credentials");
const { createSignupVerificationTokenTx, consumeSignupVerificationToken } = await import("../../lib/email-verification");
const { hashSessionToken } = await import("../../lib/auth/session-token");
const { verifyCustomerPassword } = await import("../../lib/profile/verify-password");
const T = await createTenant(`auditb9-${run}`, "business", `auditb9 ${run}`);
let n = 0;
async function pendingVictimAccount() {
  const email = `v${++n}-${run}@example.test`;
  const user = await withTenantContext(T, (tx) => tx.user.create({ data: { tenantId: T, email, name: "v", passwordHash: bcrypt.hashSync("AttackerPw-1", 4), roles: ["customer"], emailVerified: null } }));
  const attackerSession = await createTenantSession(user.id, user.sessionVersion);
  const raw = await withTenantContext(T, (tx) => createSignupVerificationTokenTx(tx, T, user.id));
  return { user, email, attackerSession, raw };
}
const sessionCount = (userId: string) => prisma.session.count({ where: { userId } });
try {
  // 1. victim verifies from a browser that holds no session of the account -> attacker password + sessions gone
  {
    const a = await pendingVictimAccount();
    const r = await consumeSignupVerificationToken(T, a.raw, null);
    assert.ok(r.ok && !r.alreadyVerified);
    assert.equal(r.ok && r.credentialsReset, true);
    const u = await withTenantContext(T, (tx) => tx.user.findUniqueOrThrow({ where: { id: a.user.id } }));
    assert.ok(u.emailVerified);
    assert.equal(u.passwordHash, null, "pre-verification password is not trusted");
    assert.equal(await sessionCount(a.user.id), 0, "attacker session revoked");
    assert.equal(u.sessionVersion, a.user.sessionVersion + 1);
    console.log("ok 1 foreign verification resets credentials");
  }
  // 2. legit signer verifies in the SAME browser (presents its own session) -> password kept, session kept and re-stamped
  {
    const a = await pendingVictimAccount();
    const other = await createTenantSession(a.user.id, a.user.sessionVersion);
    const r = await consumeSignupVerificationToken(T, a.raw, a.attackerSession.sessionToken);
    assert.ok(r.ok && r.credentialsReset === false);
    const u = await withTenantContext(T, (tx) => tx.user.findUniqueOrThrow({ where: { id: a.user.id } }));
    assert.ok(u.passwordHash);
    assert.equal(await sessionCount(a.user.id), 1, "other sessions revoked, own kept");
    const s = await prisma.session.findFirstOrThrow({ where: { userId: a.user.id } });
    assert.equal(s.sessionToken, hashSessionToken(a.attackerSession.sessionToken));
    assert.equal(s.sessionVersionAtCreation, u.sessionVersion);
    void other;
    console.log("ok 2 same-browser verification keeps the signer signed in");
  }
  // 3. already verified account: a (replayed/second) token changes nothing
  {
    const a = await pendingVictimAccount();
    await withTenantContext(T, (tx) => tx.user.update({ where: { id: a.user.id }, data: { emailVerified: new Date() } }));
    const r = await consumeSignupVerificationToken(T, a.raw, null);
    assert.ok(r.ok && r.alreadyVerified && r.credentialsReset === false);
    const u = await withTenantContext(T, (tx) => tx.user.findUniqueOrThrow({ where: { id: a.user.id } }));
    assert.ok(u.passwordHash);
    assert.equal(await sessionCount(a.user.id), 1);
    console.log("ok 3 verified account untouched");
  }
  // 4. current-password check used by email change
  {
    const email = `p-${run}@example.test`;
    const u = await withTenantContext(T, (tx) => tx.user.create({ data: { tenantId: T, email, name: "p", passwordHash: bcrypt.hashSync("RightPw-12", 4), roles: ["customer"], emailVerified: new Date() } }));
    assert.equal(await verifyCustomerPassword(T, u.id, "RightPw-12"), true);
    assert.equal(await verifyCustomerPassword(T, u.id, "wrong"), false);
    assert.equal(await verifyCustomerPassword(T, u.id, ""), false);
    const np = await withTenantContext(T, (tx) => tx.user.create({ data: { tenantId: T, email: `np-${run}@example.test`, name: "np", passwordHash: null, roles: ["customer"] } }));
    assert.equal(await verifyCustomerPassword(T, np.id, "anything"), false);
    console.log("ok 4 verifyCustomerPassword");
  }
  // 5. source contracts: email-change route demands it; the confirm route passes the presented session
  {
    const route = fs.readFileSync("app/api/storefront/profile/email-change/route.ts", "utf8");
    assert.match(route, /currentPassword/);
    assert.match(route, /verifyCustomerPassword/);
    assert.match(route, /runLoginAttempt/);
    assert.ok(route.indexOf("verifyCustomerPassword") < route.indexOf("requestEmailChange("), "password checked before a token is minted");
    const confirm = fs.readFileSync("app/api/customer/verify-email/confirm/route.ts", "utf8");
    assert.match(confirm, /tenantSessionCookie/);
    console.log("ok 5 route contracts");
  }
  console.log("all passed");
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
  process.exit(0);
}
