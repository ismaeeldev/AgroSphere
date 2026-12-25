// DEC-2: MFA recovery codes - format, hashing at rest, single use, regeneration, shared lockout, audit.
// Run: npx tsx --env-file=.env.local tests/auth-security/dec2-mfa-recovery.test.mts
import assert from "node:assert/strict";
import fs from "node:fs";
import bcrypt from "bcryptjs";
process.env.RESEND_API_KEY = ""; // the use-notice e-mail must never really send from a test (the helper swallows the failure)
import { generateRecoveryCodes, hashRecoveryCode, isRecoveryCodeShape, normalizeRecoveryCode, RECOVERY_CODE_COUNT } from "../../lib/mfa-recovery";

const codes = generateRecoveryCodes();
assert.equal(codes.length, RECOVERY_CODE_COUNT);
assert.equal(new Set(codes).size, 10, "unique");
for (const c of codes) { assert.match(c, /^[a-z2-9]{5}-[a-z2-9]{5}$/); assert.ok(isRecoveryCodeShape(c)); }
assert.equal(isRecoveryCodeShape("123456"), false, "a TOTP is never a recovery code");
assert.equal(isRecoveryCodeShape("abc"), false);
assert.equal(normalizeRecoveryCode(" ABCDE-FGHJK "), "abcdefghjk");
assert.equal(hashRecoveryCode("u1", "abcde-fghjk"), hashRecoveryCode("u1", "ABCDEFGHJK"), "format-insensitive");
assert.notEqual(hashRecoveryCode("u1", "abcde-fghjk"), hashRecoveryCode("u2", "abcde-fghjk"), "bound to the user");
assert.match(hashRecoveryCode("u1", codes[0]), /^[0-9a-f]{64}$/);
console.log("ok pure");

// every TOTP acceptance point passes allowRecovery; enrolment verification never does
for (const f of ["lib/auth/platform-credentials.ts", "app/api/platform/mfa/step-up/route.ts", "app/api/platform/mfa/reset/route.ts", "app/api/dashboard/mfa/reset/route.ts", "app/api/dashboard/staff/transfer-ownership/route.ts"]) {
  assert.match(fs.readFileSync(f, "utf8"), /allowRecovery: true/, f);
}
for (const f of ["app/api/platform/mfa/verify/route.ts", "app/api/dashboard/mfa/verify/route.ts", "app/api/platform/mfa/recovery-codes/route.ts", "app/api/dashboard/mfa/recovery-codes/route.ts"]) {
  assert.doesNotMatch(fs.readFileSync(f, "utf8"), /allowRecovery/, f + " must not accept recovery codes");
}
console.log("ok call-site contracts");

const { createTenant, purgeTenant, installSessionStub } = await import("../helpers/r12i.mts");
installSessionStub();
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const { replaceRecoveryCodes, consumeRecoveryCode, countUnusedRecoveryCodes } = await import("../../lib/mfa-recovery");
const { verifyTotpGuarded, generateTotpSecret } = await import("../../lib/mfa");
const SECRET = generateTotpSecret();
const { processMemoryStore } = await import("../../lib/rate-limit/store");
const run = Date.now().toString(36);
const T = await createTenant(`dec2-${run}`, "business", `dec2 ${run}`);
try {
  const user = await withTenantContext(T, (tx) => tx.user.create({ data: { tenantId: T, email: `o-${run}@example.test`, name: "Owner", passwordHash: bcrypt.hashSync("Passw0rd-xyz1", 4), roles: ["tenant_owner"], emailVerified: new Date() } }));
  const other = await withTenantContext(T, (tx) => tx.user.create({ data: { tenantId: T, email: `p-${run}@example.test`, name: "Other", passwordHash: null, roles: ["tenant_admin"], emailVerified: new Date() } }));

  const set1 = await replaceRecoveryCodes(user.id);
  assert.equal(await countUnusedRecoveryCodes(user.id), 10);
  const stored = await prisma.mfaRecoveryCode.findMany({ where: { userId: user.id } });
  for (const c of set1) assert.ok(!stored.some((r) => r.codeHash.includes(normalizeRecoveryCode(c)) || r.codeHash === c), "plaintext never stored");
  assert.ok(stored.every((r) => /^[0-9a-f]{64}$/.test(r.codeHash)));

  assert.equal(await consumeRecoveryCode(other.id, set1[0]), false, "another account's code is rejected");
  assert.equal(await consumeRecoveryCode(user.id, set1[0]), true);
  assert.equal(await consumeRecoveryCode(user.id, set1[0]), false, "single use");
  assert.equal(await countUnusedRecoveryCodes(user.id), 9);
  console.log("ok single use");

  const set2 = await replaceRecoveryCodes(user.id);
  assert.equal(await consumeRecoveryCode(user.id, set1[1]), false, "regeneration invalidates the old set");
  assert.equal(await countUnusedRecoveryCodes(user.id), 10);
  console.log("ok regenerate");

  // guarded path: accepted only with allowRecovery, success is audited, wrong codes feed the SAME lockout counter
  const store = processMemoryStore;
  const denied = await verifyTotpGuarded(SECRET, set2[0], user.id, store);
  assert.equal(denied.status, "invalid", "without allowRecovery a recovery code is just a wrong TOTP");
  const ok = await verifyTotpGuarded(SECRET, set2[0], user.id, store, { allowRecovery: true });
  assert.equal(ok.status, "ok");
  assert.equal(ok.status === "ok" && ok.viaRecovery, true);
  const audit = await withTenantContext(T, (tx) => tx.auditLog.findMany({ where: { actorUserId: user.id, action: "account_mfa_recovery_code_used" } }));
  assert.equal(audit.length, 1, "use is audited");
  const again = await verifyTotpGuarded(SECRET, set2[0], user.id, store, { allowRecovery: true });
  assert.equal(again.status, "invalid", "a used code fails");
  let last: Awaited<ReturnType<typeof verifyTotpGuarded>> = again;
  for (let i = 0; i < 6; i++) last = await verifyTotpGuarded(SECRET, "zzzzz-zzzzz", user.id, store, { allowRecovery: true });
  assert.ok(last.status === "locked" || (last.status === "invalid" && last.retryAfterSeconds > 0), "repeated wrong recovery codes trip the shared TOTP lockout");
  const locked = await verifyTotpGuarded(SECRET, set2[2], user.id, store, { allowRecovery: true });
  assert.equal(locked.status, "locked", "a VALID recovery code is refused while the account is locked");
  console.log("ok guarded + audited + lockout");
  console.log("all passed");
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
  process.exit(process.exitCode ?? 0);
}
