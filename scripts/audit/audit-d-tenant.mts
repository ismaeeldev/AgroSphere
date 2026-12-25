// DEV-ONLY Audit D: bare NON-demo throwaway tenant auditd2 (active, standard) + owner + customer.  create <credsFile> | purge
import { writeFileSync } from "node:fs";
import bcrypt from "bcryptjs";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const mode = process.argv[2]; const SUB = "auditd2";
try {
  if (mode === "create") {
    await prisma.tenant.deleteMany({ where: { subdomain: SUB } });
    const t = await prisma.tenant.create({ data: { name: "Audit D Two <b>x</b>", subdomain: SUB, businessCategory: "Synthetic test data", plan: "standard", status: "active", ownerName: "Audit Owner", ownerEmail: "delivered@resend.dev" } as never });
    const pw = "Td!" + Buffer.from(crypto.getRandomValues(new Uint8Array(9))).toString("base64url") + "7q";
    await withTenantContext(t.id, async (tx) => {
      const h = await bcrypt.hash(pw, 10);
      await tx.user.create({ data: { tenantId: t.id, roles: ["tenant_owner"], name: "Audit Owner", email: "owner@auditd2.test", passwordHash: h, emailVerified: new Date() } });
      await tx.user.create({ data: { tenantId: t.id, roles: ["customer"], name: "Audit Cust", email: "cust@auditd2.test", passwordHash: h, emailVerified: new Date() } });
    });
    writeFileSync(process.argv[3], JSON.stringify({ tenantId: t.id, pass: pw }));
    console.log("created", t.id);
  } else if (mode === "purge") {
    const { purgeTenant } = await import("../../tests/helpers/r12i.mts");
    const ts = await prisma.tenant.findMany({ where: { subdomain: SUB }, select: { id: true } });
    for (const t of ts) await purgeTenant(t.id).catch((e) => console.error("purge failed", String(e).slice(0, 200)));
    console.log("leftover", await prisma.tenant.count({ where: { subdomain: SUB } }));
  }
} finally { await prisma.$disconnect(); }
