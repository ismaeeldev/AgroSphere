// DEV-ONLY: enrol TOTP for the DEMO tenant's owner so /dashboard/billing (which hard-requires MFA) can be tested visually.
//   npx tsx --env-file=.env.local scripts/dev/dev-enrol-demo-mfa.mts [--secret-file <path>]        enrol
//   npx tsx --env-file=.env.local scripts/dev/dev-enrol-demo-mfa.mts --undo [--secret-file <path>] un-enrol (MFA off again)
// Then get the current 6-digit login code with:  npx tsx scripts/dev/dev-demo-totp.mts [--secret-file <path>]
//
// Safety: refuses when NODE_ENV=production, and refuses unless the tenant is the demo tenant (isDemo) AND the user is its
// tenant_owner. Uses the project's own helpers (generateTotpSecret, encrypt) and the same User fields the real
// /api/dashboard/mfa/verify route writes (mfaEnabled, mfaSecret encrypted, sessionVersion+1). The secret is written ONLY to
// the secret file (default: the OS temp dir, outside the repo), is never printed and must never be committed.
// Idempotent: safe to run after every demo reset (npm run dev:demo-mfa); a matching enrolment is left untouched.
// NOTE: the daily demo reset (lib/demo/provision.ts, 04:30 UTC) deletes and recreates the demo users, which wipes this
// enrolment. Re-run this script after a reset. (Deliberately not preserved: the real demo owner login is public.)
import { writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withPlatformContext, withTenantContext } from "@/lib/auth-db";
import { generateTotpSecret } from "@/lib/mfa";
import { decrypt, encrypt } from "@/lib/encryption";
import { DEMO_OWNER_EMAIL, DEMO_SUBDOMAIN } from "@/lib/demo/constants";

const args = process.argv.slice(2);
const undo = args.includes("--undo");
const fileArg = args.indexOf("--secret-file");
const secretFile = fileArg >= 0 ? args[fileArg + 1] : join(tmpdir(), "agrosphere-dev-demo-mfa.secret");

if (process.env.NODE_ENV === "production") { console.error("Refusing: NODE_ENV=production."); process.exit(1); }
if ((process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_live_")) { console.error("Refusing: a LIVE Stripe key means this is a production environment."); process.exit(1); }

const tenant = await withPlatformContext((tx) => tx.tenant.findUnique({ where: { subdomain: DEMO_SUBDOMAIN }, select: { id: true, isDemo: true } }));
if (!tenant || !tenant.isDemo) { console.error("Refusing: the demo tenant was not found or is not flagged isDemo."); process.exit(1); }

const result = await withTenantContext(tenant.id, async (tx) => {
  const owner = await tx.user.findFirst({ where: { tenantId: tenant.id, email: DEMO_OWNER_EMAIL, roles: { has: "tenant_owner" } }, select: { id: true, mfaEnabled: true, mfaSecret: true } });
  if (!owner) return "no-owner" as const;
  if (undo) {
    await tx.user.update({ where: { id: owner.id }, data: { mfaEnabled: false, mfaSecret: null, sessionVersion: { increment: 1 } } });
    return "undone" as const;
  }
  // Idempotent: already enrolled AND the secret file holds the stored secret -> nothing to do (no session revocation).
  if (owner.mfaEnabled && owner.mfaSecret && existsSync(secretFile)) {
    try {
      if (decrypt(owner.mfaSecret) === readFileSync(secretFile, "utf8").trim()) return "already" as const;
    } catch { /* unreadable stored secret: fall through and re-enrol */ }
  }
  const secret = generateTotpSecret();
  writeFileSync(secretFile, secret, { encoding: "utf8", mode: 0o600 });
  await tx.user.update({ where: { id: owner.id }, data: { mfaEnabled: true, mfaSecret: encrypt(secret), sessionVersion: { increment: 1 } } });
  return "enrolled" as const;
});

if (result === "undone" && existsSync(secretFile)) rmSync(secretFile);
console.log(result === "already" ? "Demo owner is already enrolled and the secret file matches: nothing to do." : result === "enrolled" ? "Demo owner enrolled in TOTP. Secret stored in the secret file (not printed). Sessions were revoked: sign in again." : result === "undone" ? "Demo owner MFA removed and secret file deleted. Sessions were revoked." : "Demo owner not found.");
process.exit(result === "no-owner" ? 1 : 0);
