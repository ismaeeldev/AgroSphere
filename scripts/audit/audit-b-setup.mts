// DEV-ONLY (audit B): throwaway tenants abta/abtb (demo-seeded) + a throwaway platform_owner and platform_staff with TOTP.
//   npx tsx --env-file=.env.local scripts/audit/audit-b-setup.mts create|purge
// Credentials are generated per run and written ONLY to the scratchpad path in AUDIT_B_SECRETS (never the repo).
import { writeFileSync, existsSync, readFileSync, unlinkSync } from "node:fs";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { generateSecret } from "otplib";
const { prisma } = await import("../../lib/prisma");
const { withPlatformContext } = await import("../../lib/auth-db");
const { encrypt } = await import("../../lib/encryption");
const { provisionDemoTenant, deleteThrowawayDemoTenant } = await import("../../lib/demo/provision");
const SUBS = ["abta", "abtb"];
const OUT = process.env.AUDIT_B_SECRETS ?? "audit-b-secrets.json";
const mode = process.argv[2];
const PLAT = ["audit-b-owner@example.test", "audit-b-staff@example.test"];
try {
  if (mode === "create") {
    const out: Record<string, unknown> = { tenants: {} };
    for (const s of SUBS) { const r = await provisionDemoTenant({ subdomain: s, trigger: "test" }); (out.tenants as Record<string, string>)[s] = r.tenantId; console.log("created", s, r.tenantId); }
    const pw = "Ab-" + randomBytes(9).toString("hex") + "!Z";
    const users: Record<string, { email: string; totp: string; id: string }> = {};
    for (const [i, email] of PLAT.entries()) {
      const totp = generateSecret();
      const role = i === 0 ? "platform_owner" : "platform_staff";
      const u = await withPlatformContext(async (tx) => {
        await tx.user.deleteMany({ where: { tenantId: null, email } });
        return tx.user.create({ data: { tenantId: null, roles: [role], name: role, email, passwordHash: await bcrypt.hash(pw, 10), emailVerified: new Date(), mfaEnabled: true, mfaSecret: encrypt(totp) } });
      });
      users[role] = { email, totp, id: u.id };
    }
    out.platformPassword = pw; out.platform = users;
    writeFileSync(OUT, JSON.stringify(out, null, 1));
    console.log("platform users created; secrets in", OUT);
  } else if (mode === "purge") {
    for (const s of SUBS) await deleteThrowawayDemoTenant(s).catch((e) => console.error("cleanup failed", s, String(e).slice(0, 200)));
    await withPlatformContext(async (tx) => {
      const us = await tx.user.findMany({ where: { tenantId: null, email: { in: PLAT } }, select: { id: true } });
      const ids = us.map((u) => u.id);
      await tx.session.deleteMany({ where: { userId: { in: ids } } });
      await tx.impersonationSession.deleteMany({ where: { adminUserId: { in: ids } } });
      await tx.user.deleteMany({ where: { id: { in: ids } } });
    }).catch((e) => console.error("platform user cleanup:", String(e).slice(0, 300)));
    console.log("leftover tenants:", await prisma.tenant.count({ where: { subdomain: { in: SUBS } } }), "platform:", await prisma.user.count({ where: { email: { in: PLAT } } }));
    if (existsSync(OUT)) unlinkSync(OUT);
  } else console.log("usage: create | purge");
} finally { await prisma.$disconnect(); }
