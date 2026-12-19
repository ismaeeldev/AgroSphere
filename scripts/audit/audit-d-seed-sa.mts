// DEV-ONLY (Audit D): creates/refreshes a throwaway platform_owner with TOTP MFA; writes creds ONLY to the given file (outside the repo).
//   npx tsx --env-file=.env.local scripts/audit/audit-d-seed-sa.mts <credsFile> [--delete]
import { writeFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { withPlatformContext } from "../../lib/auth-db";
import { generateTotpSecret } from "../../lib/mfa";
import { encrypt } from "../../lib/encryption";
if (process.env.NODE_ENV === "production" || (process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_live_")) { console.error("refuse"); process.exit(1); }
const file = process.argv[2]; const email = "audit.d.sa@agrosphere.test";
if (process.argv.includes("--delete")) {
  console.log(await withPlatformContext(async (tx) => (await tx.user.deleteMany({ where: { tenantId: null, email } })).count)); process.exit(0);
}
const password = "Ad!" + Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString("base64url") + "9z";
const secret = generateTotpSecret();
const r = await withPlatformContext(async (tx) => {
  const data = { passwordHash: await bcrypt.hash(password, 12), mfaEnabled: true, mfaSecret: encrypt(secret), emailVerified: new Date(), roles: ["platform_owner" as const] };
  const ex = await tx.user.findFirst({ where: { tenantId: null, email }, select: { id: true } });
  if (ex) { await tx.user.update({ where: { id: ex.id }, data: { ...data, sessionVersion: { increment: 1 } } }); return "updated"; }
  await tx.user.create({ data: { tenantId: null, name: "Audit D SA", email, ...data } }); return "created";
});
writeFileSync(file, JSON.stringify({ email, pass: password, secret }));
console.log(r); process.exit(0);
