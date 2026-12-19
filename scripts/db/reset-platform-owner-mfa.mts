// Break-glass: a platform_owner lost the authenticator AND every recovery code. Requires DATABASE access (that is the trust anchor).
//   OWNER_EMAIL=owner@company.com OPERATOR='your name' CONFIRM=yes npx tsx --env-file=<prod env> scripts/db/reset-platform-owner-mfa.mts
// Clears the owner's MFA secret + recovery codes, revokes every session (sessionVersion bump), writes an AuditLog row. The password is untouched;
// the owner re-enrols MFA (and gets new recovery codes) at next sign-in. Dry-run unless CONFIRM=yes. Runbook: docs/MFA-RECOVERY-RUNBOOK.md.
import { prisma } from "../../lib/prisma";
import { resetPlatformOwnerMfa } from "../../lib/mfa-admin-reset";

const email = (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
const operator = (process.env.OPERATOR ?? "").trim();
if (!email || !operator) {
  console.error("Set OWNER_EMAIL and OPERATOR (who is running this, recorded in the audit log).");
  process.exit(2);
}
if (process.env.CONFIRM !== "yes") {
  const u = await prisma.user.findFirst({ where: { tenantId: null, email, roles: { has: "platform_owner" } }, select: { id: true, mfaEnabled: true } });
  console.log(u ? `DRY RUN: would reset MFA for ${email} (mfaEnabled=${u.mfaEnabled}). Re-run with CONFIRM=yes.` : "DRY RUN: no platform_owner with that email.");
  await prisma.$disconnect();
  process.exit(u ? 0 : 1);
}
const r = await resetPlatformOwnerMfa({ email, operator });
console.log(r.ok ? `MFA reset for ${email}. Sign in and re-enrol; save the new recovery codes.` : `Not reset: ${r.reason}`);
await prisma.$disconnect();
process.exit(r.ok ? 0 : 1);
