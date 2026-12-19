import { createHash, randomBytes } from "node:crypto";
import { req } from "./audit-c-lib.mts";
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const t = (await prisma.tenant.findUnique({ where: { subdomain: "aucc1" }, select: { id: true } }))!;
const u = (await withTenantContext(t.id, (tx) => tx.user.findFirst({ where: { tenantId: t.id, email: "finance@agrosphere.com" }, select: { id: true } })))!;
const tok = randomBytes(32).toString("hex");
await withTenantContext(t.id, (tx) => tx.passwordResetToken.create({ data: { userId: u.id, token: createHash("sha256").update(tok).digest("hex"), expiresAt: new Date(Date.now() + 3600e3) } }));
for (const pw of ["Abcd!2345x", "Zx!Reset-Pass-2026"]) { const r = await req("aucc1", "POST", "/api/auth/reset-password/confirm", { body: { token: tok, newPassword: pw } }); console.log(pw.length, r.status, r.text.slice(0, 120)); }
await prisma.$disconnect();
